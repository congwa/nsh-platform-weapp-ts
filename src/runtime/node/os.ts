// `os`。

import { need } from '../services/access.ts'
import { unavailable } from '../services/config.ts'
import process from './process.ts'

export const EOL = '\n'
export const platform = () => process.platform
export const arch = () => process.arch
export function homedir(): string {
  need('homeDir')
  throw unavailable('主目录')
}
export default { EOL, platform, arch, homedir }
