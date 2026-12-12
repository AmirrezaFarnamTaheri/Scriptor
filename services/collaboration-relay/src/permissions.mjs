// Windows mode bits do not describe access. The relay operator must restrict
// the storage tree, bootstrap file and TLS key with Windows ACLs before use.
export function hasPublicPosixBits(mode, platform = process.platform) {
  return platform !== 'win32' && (mode & 0o077) !== 0
}
