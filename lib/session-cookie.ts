// Shared by the proxy (no database access) and server code.
export const SESSION_COOKIE = "studyos_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 90;

/** Reads the StudyOS session token from a raw Cookie header. */
export function readSessionCookie(header: string | null) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join("=")) || null;
  }
  return null;
}
