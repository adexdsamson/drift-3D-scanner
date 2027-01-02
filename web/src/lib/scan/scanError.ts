/** Its message can be shown as it is. */
export class ScanError extends Error {
  name = 'ScanError'
}

export const NO_READER = 'Couldn’t load the file reader. Check your connection, then try again.'
export const NO_MEMORY =
  'The browser has too little memory for this file. Close other tabs, or choose a smaller file.'
export const NO_FILE =
  'Couldn’t get this file from your computer. It may have moved, or be too large for this browser.'
export const COPC = 'This COPC file is not supported. Save it as plain LAS or LAZ, then open that.'
export const CRASHED =
  'Couldn’t read this file. It may be damaged, or too large for this browser’s memory. Choose another.'
export const UNREADABLE = 'Couldn’t read this file. It may be damaged. Choose another.'
