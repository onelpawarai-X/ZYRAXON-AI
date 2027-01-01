// Copyright (c) 2027 onelpawarai. All rights reserved.

declare module 'source-map-support' {
  export interface RawSourceMap {
    version: number | string
    file?: string
    sourceRoot?: string
    sources: string[]
    sourcesContent?: Array<string | null>
    names?: string[]
    mappings: string
    sections?: Array<{ offset: { line: number; column: number }; map: RawSourceMap }>
  }

  export interface CallSite {
    getThis(): unknown
    getTypeName(): string | null
    getFunction(): Function | undefined
    getFunctionName(): string | null
    getMethodName(): string | null
    getFileName(): string | null
    getLineNumber(): number | null
    getColumnNumber(): number | null
    getEvalOrigin(): string | undefined
    isToplevel(): boolean
    isEval(): boolean
    isNative(): boolean
    isConstructor(): boolean
  }

  export interface Options {
    retrieveSourceMap?: (source: string) => { url: string; map: string } | null
    handleUncaughtExceptions?: boolean
    environment?: 'node' | 'browser' | 'auto'
    prepareStackTrace?: (error: Error, frames: CallSite[]) => string
    filter?: (path: string) => boolean
  }

  export function install(options?: Options): void
  export function resetRetrieveHandlers(): void
  const support: ((options?: Options) => void) & {
    install(options?: Options): void
    resetRetrieveHandlers(): void
  }
  export default support
}
