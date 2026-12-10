import UnzipDefault from "./index.js";
import { extractToDir } from "./extract-to-dir.js";

export const Unzip = UnzipDefault;
export const zipEntries = UnzipDefault.zipEntries;
export const zipEntriesAsync = UnzipDefault.zipEntriesAsync;
export { extractToDir };
export default UnzipDefault;
