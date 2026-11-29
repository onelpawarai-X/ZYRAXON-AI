export const available = true

export async function resolveBinary() {
  return process.env.zyraxon_PTY_BIN || "zyraxon-pty"
}
