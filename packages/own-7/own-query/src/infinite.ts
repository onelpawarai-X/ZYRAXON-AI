// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  QueryObserver,
  type QueryClient,
  type QueryContext,
  type QueryFunction,
  type QueryKey,
  type QueryOptions,
} from "./core.ts"

export interface InfiniteData<TData, TPageParam = unknown> {
  pages: TData[]
  pageParams: TPageParam[]
}

export type GetNextPageParam<TData, TPageParam> = (
  lastPage: TData,
  allPages: TData[],
  lastPageParam: TPageParam,
  allPageParams: TPageParam[],
) => TPageParam | undefined | null

export type GetPreviousPageParam<TData, TPageParam> = GetNextPageParam<TData, TPageParam>

export interface InfiniteQueryOptions<TData, TPageParam = unknown, TKey extends QueryKey = QueryKey> extends Omit<
  QueryOptions<InfiniteData<TData, TPageParam>, TKey>,
  "queryFn" | "initialData"
> {
  queryFn: (context: QueryContext<TKey> & { pageParam: TPageParam; direction: InfiniteDirection }) => Promise<TData>
  initialPageParam: TPageParam
  getNextPageParam: GetNextPageParam<TData, TPageParam>
  getPreviousPageParam?: GetPreviousPageParam<TData, TPageParam>
  maxPages?: number
  initialData?: InfiniteData<TData, TPageParam>
}

export type InfiniteDirection = "initial" | "forward" | "backward"

export interface InfinitePageInfo<TData, TPageParam> {
  hasNextPage: boolean
  hasPreviousPage: boolean
  nextPageParam: TPageParam | undefined
  previousPageParam: TPageParam | undefined
  pages: number
  pageParams: TPageParam[]
  firstPage: TData | undefined
  lastPage: TData | undefined
}

export function getPageInfo<TData, TPageParam>(
  data: InfiniteData<TData, TPageParam> | undefined,
  options: {
    getNextPageParam?: GetNextPageParam<TData, TPageParam>
    getPreviousPageParam?: GetPreviousPageParam<TData, TPageParam>
  } = {},
): InfinitePageInfo<TData, TPageParam> {
  if (!data || data.pages.length === 0) {
    return {
      hasNextPage: false,
      hasPreviousPage: false,
      nextPageParam: undefined,
      previousPageParam: undefined,
      pages: 0,
      pageParams: [],
      firstPage: undefined,
      lastPage: undefined,
    }
  }
  const lastIndex = data.pages.length - 1
  const lastPage = data.pages[lastIndex]!
  const firstPage = data.pages[0]!
  const nextPageParam = options.getNextPageParam
    ? (options.getNextPageParam(lastPage, data.pages, data.pageParams[lastIndex] as TPageParam, data.pageParams) ??
      undefined)
    : undefined
  const previousPageParam = options.getPreviousPageParam
    ? (options.getPreviousPageParam(firstPage, data.pages, data.pageParams[0] as TPageParam, data.pageParams) ??
      undefined)
    : undefined
  return {
    hasNextPage: nextPageParam !== undefined,
    hasPreviousPage: previousPageParam !== undefined,
    nextPageParam,
    previousPageParam,
    pages: data.pages.length,
    pageParams: data.pageParams,
    firstPage,
    lastPage,
  }
}

/** Applies `maxPages` by dropping from the opposite end of the direction of travel. */
export function trimPages<TData, TPageParam>(
  data: InfiniteData<TData, TPageParam>,
  maxPages: number | undefined,
  direction: InfiniteDirection,
): InfiniteData<TData, TPageParam> {
  if (!maxPages || data.pages.length <= maxPages) return data
  if (direction === "backward") {
    return {
      pages: data.pages.slice(0, maxPages),
      pageParams: data.pageParams.slice(0, maxPages),
    }
  }
  const start = data.pages.length - maxPages
  return {
    pages: data.pages.slice(start),
    pageParams: data.pageParams.slice(start),
  }
}

/** Builds the query function that appends or prepends pages based on the requested direction. */
export function createInfiniteQueryFn<TData, TPageParam, TKey extends QueryKey>(
  options: InfiniteQueryOptions<TData, TPageParam, TKey>,
  getDirection: () => InfiniteDirection,
  getCurrent: () => InfiniteData<TData, TPageParam> | undefined,
): QueryFunction<InfiniteData<TData, TPageParam>, TKey> {
  return async (context) => {
    const direction = getDirection()
    const current = getCurrent()
    if (direction === "initial" || !current || current.pages.length === 0) {
      const page = await options.queryFn({ ...context, pageParam: options.initialPageParam, direction: "initial" })
      return { pages: [page], pageParams: [options.initialPageParam] }
    }
    if (direction === "forward") {
      const info = getPageInfo(current, options)
      if (info.nextPageParam === undefined) return current
      const page = await options.queryFn({ ...context, pageParam: info.nextPageParam, direction: "forward" })
      return trimPages(
        { pages: [...current.pages, page], pageParams: [...current.pageParams, info.nextPageParam] },
        options.maxPages,
        "forward",
      )
    }
    const info = getPageInfo(current, options)
    if (info.previousPageParam === undefined) return current
    const page = await options.queryFn({ ...context, pageParam: info.previousPageParam, direction: "backward" })
    return trimPages(
      { pages: [page, ...current.pages], pageParams: [info.previousPageParam, ...current.pageParams] },
      options.maxPages,
      "backward",
    )
  }
}

export interface InfiniteQueryHandle<TData, TPageParam> {
  readonly data: InfiniteData<TData, TPageParam> | undefined
  readonly pageInfo: InfinitePageInfo<TData, TPageParam>
  fetchNextPage(): Promise<InfiniteData<TData, TPageParam> | undefined>
  fetchPreviousPage(): Promise<InfiniteData<TData, TPageParam> | undefined>
  refetchAll(): Promise<InfiniteData<TData, TPageParam> | undefined>
}

/** Imperative infinite-query helper that tracks direction across refetches. */
export function createInfiniteQuery<TData, TPageParam, TKey extends QueryKey>(
  client: QueryClient,
  options: InfiniteQueryOptions<TData, TPageParam, TKey>,
): InfiniteQueryHandle<TData, TPageParam> {
  let direction: InfiniteDirection = "initial"
  const observer: QueryObserver<InfiniteData<TData, TPageParam>, TKey> = client.query<
    InfiniteData<TData, TPageParam>,
    TKey
  >({
    ...(options as unknown as QueryOptions<InfiniteData<TData, TPageParam>, TKey>),
    queryFn: createInfiniteQueryFn(
      options,
      () => direction,
      () => observer.getCurrentResult().data,
    ),
  })

  const run = async (nextDirection: InfiniteDirection): Promise<InfiniteData<TData, TPageParam> | undefined> => {
    direction = nextDirection
    try {
      return await observer.fetch()
    } catch {
      return observer.getCurrentResult().data
    } finally {
      direction = "initial"
    }
  }

  return {
    get data() {
      return observer.getCurrentResult().data
    },
    get pageInfo() {
      return getPageInfo(observer.getCurrentResult().data, options)
    },
    fetchNextPage: () => run("forward"),
    fetchPreviousPage: () => run("backward"),
    refetchAll: () => run("initial"),
  }
}
