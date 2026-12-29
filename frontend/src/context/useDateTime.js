import { useContext } from "react";
import DateTimeContext from "./DateTimeContextBase";

export function useDateTime() {
  const value = useContext(DateTimeContext);

  if (!value) {
    throw new Error("useDateTime must be used inside DateTimeProvider.");
  }

  return value;
}
