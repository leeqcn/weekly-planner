/**
 * 「要改的那一行在本地数据里找不到」。
 *
 * 多标签页同时打开时可能出现：在另一个标签页删掉了这条，当前页内存里还留着。
 * 上层的处理是重新读一次再把话说明白（见 usePlanner 的 act）。
 */
export function rowGone(table, id) {
  console.warn(`[weekly-planner] ${table} id=${id} 没匹配到任何行 —— 界面数据和本地存储对不上`)
  const e = new Error(`${table} ${id} not found`)
  e.code = 'ROW_GONE'
  e.table = table
  e.rowId = id
  return e
}

/** 浏览器 localStorage 空间满时的统一错误。 */
export function storageFull() {
  const e = new Error('localStorage quota exceeded')
  e.code = 'STORAGE_FULL'
  return e
}
