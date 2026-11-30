import path from "node:path";

// Where StudyOS keeps its database and uploaded PDFs.
// Locally: ./data and ./uploads. On a host, set STUDYOS_DATA_DIR to a persistent disk (for example /var/data).
const customDir = process.env.STUDYOS_DATA_DIR?.trim();

export const dataDir = customDir ? path.resolve(customDir) : path.join(process.cwd(), "data");
export const uploadsDir = customDir ? path.join(dataDir, "uploads") : path.join(process.cwd(), "uploads");
