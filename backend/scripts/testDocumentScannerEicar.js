const fs = require("fs");
const os = require("os");
const path = require("path");
if (!process.env.CLAMSCAN_PATH && fs.existsSync("/opt/homebrew/bin/clamscan")) {
  process.env.CLAMSCAN_PATH = "/opt/homebrew/bin/clamscan";
}
if (!process.env.CLAMAV_DATABASE_DIR && fs.existsSync("/opt/homebrew/var/lib/clamav")) {
  process.env.CLAMAV_DATABASE_DIR = "/opt/homebrew/var/lib/clamav";
}
const { scanWithClamAV } = require("../middleware/documentUpload");

const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
(async () => {
  const filePath = path.join(os.tmpdir(), `hn-ems-eicar-${process.pid}-${Date.now()}.txt`);
  try {
    await fs.promises.writeFile(filePath, EICAR, { mode: 0o600 });
    const result = await scanWithClamAV(filePath);
    if (result.clean !== false) {
      throw new Error("ClamAV did not identify the EICAR test file as infected.");
    }
    console.log("PASS: ClamAV detected the EICAR test fixture.");
  } finally {
    await fs.promises.unlink(filePath).catch(() => {});
  }
})().catch(error => {
  console.error("Document scanner EICAR test failed:", error.message);
  process.exitCode = 1;
});
