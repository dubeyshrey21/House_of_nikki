const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { spawn } = require("child_process");
const yauzl = require("yauzl");

const uploadDir = path.join(__dirname, "..", "private_uploads", "employee-documents");

fs.mkdirSync(uploadDir, { recursive: true });

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_DOCX_ENTRIES = 1000;
const MAX_DOCX_EXPANDED_SIZE = 50 * 1024 * 1024;
const MAX_DOCX_ENTRY_SIZE = 20 * 1024 * 1024;

const allowed = {
  ".pdf": ["application/pdf"],
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".png": ["image/png"],
  ".docx": [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/octet-stream"
  ]
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  }
});

const uploader = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
    fields: 10,
    fieldSize: 16 * 1024,
    parts: 12
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();

    if (!allowed[ext] || !allowed[ext].includes(file.mimetype)) {
      return cb(new Error("Unsupported file. Upload PDF, JPG, PNG or genuine DOCX only. ZIP files are not permitted."));
    }

    cb(null, true);
  }
});

const removeUploadedFile = async file => {
  if (file?.path) {
    await fs.promises.unlink(file.path).catch(() => {});
  }
};

const validateDocx = filePath => new Promise((resolve, reject) => {
  yauzl.open(filePath, {
    lazyEntries: true,
    autoClose: true,
    validateEntrySizes: true,
    strictFileNames: true
  }, (openError, zip) => {
    if (openError || !zip) {
      return reject(new Error("Invalid or corrupted DOCX archive."));
    }

    let entryCount = 0;
    let expandedSize = 0;
    let settled = false;

    const requiredEntries = new Set([
      "[Content_Types].xml",
      "_rels/.rels",
      "word/document.xml"
    ]);

    const finish = error => {
      if (settled) return;
      settled = true;

      if (error) {
        try { zip.close(); } catch (_) {}
        reject(error);
      } else {
        resolve();
      }
    };

    zip.on("error", () => finish(new Error("Unable to inspect DOCX archive.")));

    zip.on("entry", entry => {
      try {
        entryCount++;

        if (entryCount > MAX_DOCX_ENTRIES) {
          return finish(new Error("DOCX contains too many archive entries."));
        }

        const name = entry.fileName;

        if (
          !name ||
          name.startsWith("/") ||
          name.includes("\\") ||
          name.split("/").includes("..") ||
          name.includes(":")
        ) {
          return finish(new Error("DOCX contains an unsafe archive path."));
        }

        if (entry.generalPurposeBitFlag & 0x1) {
          return finish(new Error("Encrypted DOCX files are not permitted."));
        }

        const unixMode = (entry.externalFileAttributes >>> 16) & 0xF000;

        if (unixMode === 0xA000) {
          return finish(new Error("DOCX symbolic links are not permitted."));
        }

        const lowerName = name.toLowerCase();

        if (
          lowerName.endsWith("vbaproject.bin") ||
          lowerName.startsWith("word/embeddings/") ||
          lowerName.startsWith("word/activex/") ||
          /\.(exe|dll|js|vbs|bat|cmd|ps1|sh|jar)$/i.test(lowerName)
        ) {
          return finish(new Error("DOCX contains macros, embedded objects or executable content."));
        }

        const uncompressed = Number(entry.uncompressedSize || 0);
        const compressed = Number(entry.compressedSize || 0);

        if (
          uncompressed > MAX_DOCX_ENTRY_SIZE ||
          !Number.isFinite(uncompressed) ||
          !Number.isFinite(compressed)
        ) {
          return finish(new Error("DOCX contains an oversized archive entry."));
        }

        expandedSize += uncompressed;

        if (expandedSize > MAX_DOCX_EXPANDED_SIZE) {
          return finish(new Error("DOCX expanded content exceeds the permitted limit."));
        }

        if (
          uncompressed > 1024 * 1024 &&
          (compressed === 0 || uncompressed / compressed > 100)
        ) {
          return finish(new Error("DOCX compression ratio is unsafe."));
        }

        if (!name.endsWith("/")) {
          requiredEntries.delete(name);
        }

        zip.readEntry();
      } catch (_) {
        finish(new Error("DOCX validation failed."));
      }
    });

    zip.on("end", () => {
      if (settled) return;

      if (requiredEntries.size > 0) {
        return finish(new Error("File is not a valid Office DOCX document."));
      }

      finish();
    });

    zip.readEntry();
  });
});

const validateFileContent = async file => {
  const ext = path.extname(file.originalname || "").toLowerCase();
  const handle = await fs.promises.open(file.path, "r");

  try {
    const header = Buffer.alloc(8);
    const { bytesRead } = await handle.read(header, 0, 8, 0);
    const signature = header.subarray(0, bytesRead);

    const valid =
      (ext === ".pdf" && signature.subarray(0, 5).toString() === "%PDF-") ||
      ((ext === ".jpg" || ext === ".jpeg") &&
        signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff) ||
      (ext === ".png" &&
        signature.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
      (ext === ".docx" &&
        signature[0] === 0x50 && signature[1] === 0x4b);

    if (!valid) {
      throw new Error("The file content does not match its file type.");
    }
  } finally {
    await handle.close();
  }

  if (ext === ".docx") {
    await validateDocx(file.path);
  }
};

const scanWithClamAV = filePath => new Promise((resolve, reject) => {
  const scanner = process.env.CLAMSCAN_PATH || "clamscan";
  const databaseDir = process.env.CLAMAV_DATABASE_DIR ||
    "/opt/homebrew/var/lib/clamav";

  const args = [
    "--no-summary",
    "--infected",
    "--max-filesize=10M",
    "--max-scansize=50M"
  ];

  if (fs.existsSync(databaseDir)) {
    args.push(`--database=${databaseDir}`);
  }

  args.push(filePath);

  let output = "";
  let settled = false;

  const child = spawn(scanner, args, { shell: false });

  const finish = (error, result) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);

    if (error) reject(error);
    else resolve(result);
  };

  const timeout = setTimeout(() => {
    child.kill("SIGKILL");
    finish(new Error("Antivirus scan timed out."));
  }, 60000);

  child.stdout.on("data", data => {
    output += data.toString();
  });

  child.stderr.on("data", data => {
    output += data.toString();
  });

  child.on("error", () => {
    finish(new Error("Antivirus scanner is unavailable."));
  });

  child.on("close", code => {
    if (code === 0) {
      return finish(null, { clean: true });
    }

    if (code === 1) {
      return finish(null, { clean: false });
    }

    finish(new Error("Antivirus scan could not be completed."));
  });
});

const uploadEmployeeDocument = (req, res, next) => {
  uploader.single("document")(req, res, async error => {
    if (error) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;

      return res.status(status).json({
        success: false,
        message: error.code === "LIMIT_FILE_SIZE"
          ? "File exceeds the 10 MB upload limit."
          : error.message || "Unable to process uploaded file."
      });
    }

    return next();
  });
};

const validateAndScanEmployeeDocument = async (req, res, next) => {
  if (!req.file) return next();

  try {
    await validateFileContent(req.file);

    const result = await scanWithClamAV(req.file.path);

    if (!result.clean) {
      await removeUploadedFile(req.file);

      return res.status(422).json({
        success: false,
        message: "Security check failed. The uploaded file was identified as potentially harmful and has been rejected."
      });
    }

    return next();
  } catch (error) {
    await removeUploadedFile(req.file);

    const unavailable = /unavailable|timed out|could not be completed/i.test(error.message);

    console.error("Document security check:", error.message);

    return res.status(unavailable ? 503 : 400).json({
      success: false,
      message: unavailable
        ? "Document security scanning is temporarily unavailable. Please try again later."
        : error.message || "Document security validation failed."
    });
  }
};

module.exports = {
  uploadEmployeeDocument,
  validateAndScanEmployeeDocument,
  // Exported for isolated antivirus regression tests; route middleware remains unchanged.
  scanWithClamAV
};
