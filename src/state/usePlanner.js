import { useCallback, useEffect, useRef, useState } from 'react'
import { buildEntriesFor } from '../lib/generate'
import { addDays, dateKey, retentionCutoff, weekDays, weekStart, combineDateTime } from '../lib/dates'
import { DEFAULT_CATEGORIES } from '../lib/categories'
import { buildRollups, staleRollupKeys } from '../lib/rollup'
import { buildSeed } from '../lib/sampleSeed'
import { STORAGE_KEY } from '../lib/repo/local'
import { tr } from '../lib/i18n'

/**
 * 流水明细保留 4 周，超期删除，数据库不会一直变大。
 * 统计不受影响 —— 明细被删之前已经落进 daily_rollup 了（见下面的 syncRollups）。
 */
export const RETENTION_DAYS = 28

/**
 * 汇总往回看多久。比保留期长得多是有意的 —— 清理只在打开 app 时跑，
 * 隔很久没开就会积压一堆超期明细，它们必须先被汇总下来再删。
 * 稳态下这个范围里其实只有 28 天的数据，查起来不贵。
 */
const ROLLUP_LOOKBACK_DAYS = 400

const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, obj?.[k] ?? null]))

/**
 * 写失败时屏幕顶上该显示什么。
 *
 * ROW_GONE 是仓库层判出来的「这条在本地数据里已经不在了」（常见于同时开了两个标签页）；
 * STORAGE_FULL 是浏览器 localStorage 空间满。
 * detail 把技术细节收在错误条里的「详情」后面，方便排查。
 */
function describeWriteError(e) {
  const gone = e?.code === 'ROW_GONE'
  const full = e?.code === 'STORAGE_FULL'
  return {
    message: full
      ? tr('浏览器本地存储空间已满，改动没有保存。可以先在「设置」里导出 JSON 备份，再清理部分浏览器数据。')
      : gone
        ? tr('这条数据已经不存在了。页面刚刚重新读取过，再试一次就好。')
        : (e?.message ?? String(e)),
    detail: [
      e?.code ?? 'ERR',
      e?.table && e?.rowId ? `${e.table} id=${e.rowId}` : null,
      gone || full ? null : e?.message,
      new Date().toLocaleString(),
    ]
      .filter(Boolean)
      .join(' · '),
  }
}

/**
 * 全部数据加载 / 写入都收在这里，组件只管渲染。
 * 一次只加载当前显示这一周的流水数据，页面轻量。
 */
export function usePlanner(repo) {
  const [monday, setMonday] = useState(() => weekStart(new Date()))
  const [templates, setTemplates] = useState([])
  const [categories, setCategories] = useState([])
  const [entries, setEntries] = useState([])
  // 生成器专用：含已删除条目的 (template_id, date)。
  // 拿还活着的 entries 当判据的话，删掉的会被重新生成出来
  const [entryKeys, setEntryKeys] = useState([])
  const [habitLogs, setHabitLogs] = useState([])
  const [focus, setFocus] = useState([])
  const [specialDays, setSpecialDays] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setErrorText] = useState(null)
  const [errorDetail, setErrorDetail] = useState(null)
  /**
   * setError(消息) 照旧；出错时另外能带一段技术细节，给错误条里的「详情」用。
   * 不带细节就等于把上一条的细节清掉 —— 不然新错误下面挂着旧错误的 id，
   * 比没有还糟。
   */
  const setError = useCallback((msg, detail = null) => {
    setErrorText(msg)
    setErrorDetail(msg ? detail : null)
  }, [])
  const [undoLabel, setUndoLabel] = useState(null)

  const days = weekDays(monday)
  const fromKey = dateKey(days[0])
  const toKey = dateKey(days[6])
  const purged = useRef(false)
  const undoStack = useRef([])

  const load = useCallback(async () => {
    setError(null)
    try {
      const [tpl, cat, ent, keys, logs, foc, sp] = await Promise.all([
        repo.listTemplates(),
        repo.listCategories(),
        repo.listEntries(fromKey, toKey),
        repo.listEntryKeys(fromKey, toKey),
        repo.listHabitLogs(fromKey, toKey),
        repo.listWeeklyFocus(fromKey),
        repo.listSpecialDays(fromKey, toKey),
      ])
      setTemplates(tpl)
      setCategories(cat)
      setEntries(ent)
      setEntryKeys(keys)
      setHabitLogs(logs)
      setFocus(foc)
      setSpecialDays(sp)
      return { templates: tpl, entries: ent, entryKeys: keys, categories: cat }
    } catch (e) {
      setError(e.message ?? String(e))
      return null
    } finally {
      setLoading(false)
    }
  }, [repo, fromKey, toKey, setError])

  /**
   * App 挂载时跑一次，三件事**必须按这个顺序**：
   *
   *   1. 没有分类就建一套默认的（第一次进来）
   *   2. 把保留期内的每一天整个重算成汇总，覆盖写回
   *   3. 才轮到清理明细
   *
   * 2 在 3 前面是关键：一天的数据在被删掉之前，已经被写进汇总二十多次了。
   * 反过来的话，超过 28 天没打开 app，那段时间的统计就永远没了。
   *
   * 重算而不是增量：整段覆盖是幂等的，漏跑错跑下次自动修好。
   * 增量要维护「统计到哪天了」的水位线，漏一次少一段、重一次多一段，
   * 而且出了问题根本发现不了。
   */
  useEffect(() => {
    if (purged.current) return
    purged.current = true
    ;(async () => {
      try {
        const existing = await repo.listCategories()
        if (!existing.length) {
          for (const c of DEFAULT_CATEGORIES) await repo.createCategory(c)
          await load()
        }
      } catch { /* 建默认分类失败不该挡住 app */ }

      const cutoff = retentionCutoff(RETENTION_DAYS)
      try {
        await syncRollups(repo, cutoff, dateKey(new Date()))
      } catch (e) {
        setError(`统计汇总失败：${e.message ?? e}`)
        return // 汇总没成功就绝对不能往下删明细
      }
      await repo.purgeOlderThan(cutoff).catch(() => {})
    })()
    // load 每次切周都会变，但这段只跑一次（purged 挡着），不进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo])

  // 切周 / 首次进入：加载数据，并按模板补齐当周（及未来周）的日程。
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    ;(async () => {
      try {
        const loaded = await load()
        if (cancelled || !loaded) return
        const today = dateKey(new Date())
        if (toKey < today) return // 过去的周不回填，避免凭空造历史
        // 本周里已经过去的那几天同样不回填 —— 同一条原则，粒度细到天
        const rows = buildEntriesFor(loaded.templates, days, loaded.entryKeys, today)
        if (!rows.length) return
        await repo.createEntries(rows)
        if (!cancelled) await load()
      } catch (e) {
        if (!cancelled) setError(`生成日程失败：${e.message ?? e}`)
      }
    })()
    return () => {
      cancelled = true
    }
    // days 每次渲染都是新数组，用 fromKey/toKey 作为真实依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, repo, fromKey, toKey])

  /**
   * 切回前台时把这个页面「重新对一遍表」。
   *
   * 手机上很少有人真去关标签页，都是切到别的程序、过几个小时甚至隔夜再回来。
   * 挂久了两样东西会变旧：
   *   1. **「今天是几号」**：monday 是挂载时算一次的。挂过一夜，界面上的「本周」可能已经是上周了。
   *   2. **内存里的数据**：期间如果在同一浏览器的另一个标签页改过，重新读一遍就能对上。
   *
   * 只在**离开超过 30 秒**时才做：下拉一下通知栏、瞄一眼别的 app 就回来，不重复刷。
   */
  const hiddenAt = useRef(null)
  const lastSeen = useRef(new Date())
  useEffect(() => {
    const RESYNC_AFTER_MS = 30_000

    const resync = async () => {
      const away = hiddenAt.current ? Date.now() - hiddenAt.current : 0
      hiddenAt.current = null
      if (away < RESYNC_AFTER_MS) return

      // 跨过午夜了。本来就在看「本周」的，跟着翻到新的本周；
      // 特意翻到别的周去看的，不动他 —— 他正看着的东西不该被系统挪走。
      const now = new Date()
      const next = weekStart(now)
      const weekMoved =
        dateKey(now) !== dateKey(lastSeen.current) &&
        dateKey(monday) === dateKey(weekStart(lastSeen.current)) &&
        dateKey(monday) !== dateKey(next)
      if (weekMoved) setMonday(next)
      lastSeen.current = now

      // 换了周就别在这儿再读一次：换周本身会触发加载，
      // 两个并发的读回来的是不同周的数据，谁后到谁说了算
      if (!weekMoved) await load()
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt.current = Date.now()
      else resync()
    }
    const onStorage = (e) => {
      if (e.key === STORAGE_KEY) load()
    }
    document.addEventListener('visibilitychange', onVisibility)
    // iOS 从后台回来有时只发 focus 不发 visibilitychange，两个都听
    window.addEventListener('focus', resync)
    // 同一浏览器开了多个标签页时，另一页改了本地存储这里自动同步
    window.addEventListener('storage', onStorage)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', resync)
      window.removeEventListener('storage', onStorage)
    }
  }, [load, monday])

  const generateWeek = useCallback(async () => {
    try {
      const rows = buildEntriesFor(templates, days, entryKeys, dateKey(new Date()))
      if (rows.length) await repo.createEntries(rows)
      await load()
      return rows.length
    } catch (e) {
      setError(`生成日程失败：${e.message ?? e}`)
      return 0
    }
  }, [repo, templates, entryKeys, days, load, setError])

  /**
   * 所有写操作都走这里：动手之前先把「怎么撤回」记下来。
   * 撤销栈只保留最近 30 步，按一次退一步。
   */
  const act = useCallback(
    async (label, run, inverse) => {
      try {
        const out = await run()
        if (inverse) {
          undoStack.current.push({ label, inverse: () => inverse(out) })
          if (undoStack.current.length > 30) undoStack.current.shift()
          setUndoLabel(label)
        }
        await load()
        return out
      } catch (e) {
        /**
         * 写失败之后**必须重新读一次**。
         *
         * 写失败最常见的原因就是内存里那份数据和服务器对不上了（比如这条在
         * 别处已经没了）。不重读的话，屏幕上还是那份过时的数据，再点一次还是
         * 同一个错 —— 只能自己去刷新页面。这里替他刷。
         *
         * 顺序不能反：load() 一进去就 setError(null)，先设消息会被它抹掉。
         */
        const { message, detail } = describeWriteError(e)
        await load().catch(() => {})
        setError(message, detail)
      }
    },
    [load, setError],
  )

  const undo = useCallback(async () => {
    const op = undoStack.current.pop()
    setUndoLabel(undoStack.current.at(-1)?.label ?? null)
    if (!op) return
    let failed = null
    try {
      await op.inverse()
    } catch (e) {
      failed = describeWriteError(e)
    }
    // 和 act 里一样：load() 一进去就清 error，消息只能放在它后面
    await load()
    if (failed) setError(`${tr('撤销失败')}：${failed.message}`, failed.detail)
  }, [load, setError])

  const findEntry = (id) => entries.find((e) => e.id === id)

  return {
    mode: repo.mode,
    loading,
    error,
    errorDetail,
    clearError: () => setError(null),
    undo,
    undoLabel,
    canUndo: Boolean(undoLabel),
    monday,
    days,
    isCurrentWeek: fromKey === dateKey(weekStart(new Date())),
    goToDate: (date) => setMonday(weekStart(date)),
    shiftWeek: (delta) => setMonday((m) => addWeeks(m, delta)),
    templates,
    categories,
    entries,
    entryKeys,
    habitLogs,
    focus,
    specialDays,
    reload: load,
    generateWeek,

    /**
     * 统计页打开时调一次：先把这次会话里改过的东西重算进汇总，再读回来。
     * 不在每次写入后都跑 —— 那是每一下拖动都多两次往返，而统计不看实时。
     */
    loadStats: async (weeks = 12) => {
      const today = dateKey(new Date())
      try {
        await syncRollups(repo, retentionCutoff(RETENTION_DAYS), today)
      } catch (e) {
        setError(`统计汇总失败：${e.message ?? e}`)
      }
      const from = dateKey(addDays(weekStart(new Date()), -7 * (weeks - 1)))
      return repo.listRollups(from, today)
    },

    createCategory: (data) =>
      act(`新建分类「${data.name}」`, () => repo.createCategory(data), (created) =>
        repo.updateCategory(created.id, { is_active: false }),
      ),

    updateCategory: (id, patch) => {
      const before = categories.find((c) => c.id === id)
      return act(
        `修改分类「${before?.name ?? ''}」`,
        () => repo.updateCategory(id, patch),
        () => repo.updateCategory(id, pick(before, Object.keys(patch))),
      )
    },

    createTemplate: (data) =>
      act(`新建「${data.title}」`, () => repo.createTemplate(data), (created) =>
        repo.deleteTemplate(created.id),
      ),

    updateTemplate: async (id, patch) => {
      const before = templates.find((t) => t.id === id)
      const today = dateKey(new Date())

      // 标题和「留」这两样是数据，已经生成的条目里存的是当时的副本，
      // 改模板必须把它们一起改掉，否则周视图还显示旧标题。
      // （颜色和分类不在这里 —— 它们渲染时直接从模板取，不存副本。）
      const spread = Object.fromEntries(
        ['title', 'keep_in_todo'].filter((k) => k in patch).map((k) => [k, patch[k]]),
      )
      const affected = Object.keys(spread).length
        ? entries.filter((e) => e.template_id === id && e.date >= today)
        : []

      // 时间和时长同样是生成时抄进条目的，以前不往前传 —— 结果是改了模板，
      // 待办里躺着的还是旧时长，而「排入」找空档用的正是条目上的那个数。
      //
      // 现在跟着改，但守两条线：
      //   1. 只动今天及以后。历史就该保持当时的样子。
      //   2. 手动动过的不覆盖。判据是「这条还和**旧模板**长得一模一样吗」——
      //      一样就是模板生的、没人碰过，跟着走；不一样说明你对那天另有安排。
      //   3. 已经开始 / 做完 / 跳过的不动：那时候的计划是什么就是什么，
      //      事后改计划会让「计划 vs 实际」失真。
      const timeChanged = ['start_time', 'end_time'].some((k) => k in patch)
      const durChanged = ['min_duration_minutes', 'max_duration_minutes'].some((k) => k in patch)
      const sameMoment = (a, b) =>
        a == null || b == null ? a == null && b == null : new Date(a).getTime() === new Date(b).getTime()

      const retimed = []
      if (before && (timeChanged || durChanged)) {
        const next = { ...before, ...patch }
        for (const e of await repo.listEntriesByTemplate(id, today)) {
          if (e.status !== 'planned') continue
          const p = {}
          if (
            timeChanged &&
            sameMoment(e.planned_start, combineDateTime(e.date, before.start_time)) &&
            sameMoment(e.planned_end, combineDateTime(e.date, before.end_time))
          ) {
            p.planned_start = combineDateTime(e.date, next.start_time)
            p.planned_end = combineDateTime(e.date, next.end_time)
          }
          if (
            durChanged &&
            (e.min_duration_minutes ?? null) === (before.min_duration_minutes ?? null) &&
            (e.max_duration_minutes ?? null) === (before.max_duration_minutes ?? null)
          ) {
            p.min_duration_minutes = next.min_duration_minutes ?? null
            p.max_duration_minutes = next.max_duration_minutes ?? null
          }
          if (Object.keys(p).length) {
            retimed.push({ id: e.id, patch: p, before: pick(e, Object.keys(p)) })
          }
        }
      }

      return act(
        `修改「${before?.title ?? ''}」`,
        async () => {
          await repo.updateTemplate(id, patch)
          if (affected.length) await repo.updateEntriesByTemplate(id, spread, today)
          for (const r of retimed) await repo.updateEntry(r.id, r.patch)
        },
        async () => {
          await repo.updateTemplate(id, pick(before, Object.keys(patch)))
          for (const e of affected) {
            await repo.updateEntry(e.id, pick(e, Object.keys(spread)))
          }
          for (const r of retimed) await repo.updateEntry(r.id, r.before)
        },
      )
    },

    deleteTemplate: async (id) => {
      const before = templates.find((t) => t.id === id)

      // 删之前先把会被连带带走的两样东西记下来 —— 删完就查不到了：
      //   habits_log       on delete cascade   → 打卡历史真的没了
      //   schedule_entries on delete set null  → 行还在，但和模板断了链
      // 第二样漏掉的话，撤销之后生成器看不见「这个坑被占着」，
      // 下次打开会把这一周的条目再生成一份，变成两条一模一样的。
      const [logs, entryIds] = await Promise.all([
        repo.listHabitLogsByTemplate(id),
        repo.listEntryIdsByTemplate(id),
      ])

      return act(
        `删除「${before?.title ?? ''}」`,
        () => repo.deleteTemplate(id),
        async () => {
          await repo.createTemplate(before) // 带原 id 放回去
          await repo.relinkEntries(entryIds, id)
          await repo.restoreHabitLogs(logs)
        },
      )
    },

    addEntry: (row) =>
      act(`新增「${row.title}」`, () => repo.createEntries([row]), (created) =>
        created?.[0] ? repo.deleteEntry(created[0].id) : undefined,
      ),

    /** 一次改多条，合成一步撤销 —— 拖动多个块时用。 */
    updateEntries: (updates, label) => {
      const before = updates.map(({ id, patch }) => ({
        id,
        patch: pick(findEntry(id), Object.keys(patch)),
      }))
      return act(
        label ?? `修改 ${updates.length} 项`,
        async () => {
          for (const { id, patch } of updates) await repo.updateEntry(id, patch)
        },
        async () => {
          for (const { id, patch } of before) await repo.updateEntry(id, patch)
        },
      )
    },

    updateEntry: (id, patch, label) => {
      const before = findEntry(id)
      return act(
        label ?? `修改「${before?.title ?? ''}」`,
        () => repo.updateEntry(id, patch),
        () => repo.updateEntry(id, pick(before, Object.keys(patch))),
      )
    },

    /**
     * 删除是**打墓碑**不是真删（db/0009）：(template_id, date) 那个坑还占着，
     * 模板生成器就不会把它再长回来。撤销只要把墓碑抹掉。
     */
    deleteEntry: (id) =>
      act(
        `删除「${findEntry(id)?.title ?? ''}」`,
        () => repo.deleteEntry(id),
        () => repo.restoreEntry(id),
      ),

    saveHabitLog: (log) => {
      const before = habitLogs.find(
        (l) => l.template_id === log.template_id && l.date === log.date,
      )
      const name = templates.find((t) => t.id === log.template_id)?.title ?? ''
      return act(
        `打卡「${name}」`,
        () => repo.upsertHabitLog(log),
        () =>
          before
            ? repo.upsertHabitLog(before)
            : repo.deleteHabitLog(log.template_id, log.date),
      )
    },

    saveFocus: (items) => {
      const before = focus.map((f) => f.title)
      return act(
        tr('修改本周关注'),
        () => repo.saveWeeklyFocus(fromKey, items),
        () => repo.saveWeeklyFocus(fromKey, before),
      )
    },

    setSpecialDay: (date, label) => {
      const before = specialDays.find((s) => s.date === date)?.label ?? ''
      return act(
        label ? `标记「${label}」` : tr('取消特殊日'),
        () => repo.setSpecialDay(date, label),
        () => repo.setSpecialDay(date, before),
      )
    },

    exportBackup: async () => {
      const today = dateKey(new Date())
      await syncRollups(repo, retentionCutoff(RETENTION_DAYS), today).catch(() => {})
      return repo.exportData()
    },

    importBackup: async (payload) => {
      const next = await repo.importData(payload)
      undoStack.current = []
      setUndoLabel(null)
      if (!next.categories.length) {
        for (const c of DEFAULT_CATEGORIES) await repo.createCategory(c)
      }
      await load()
      return next
    },

    loadSampleData: async () => {
      const seed = buildSeed()
      await repo.replaceData(seed)
      undoStack.current = []
      setUndoLabel(null)
      const loaded = await load()
      if (loaded) {
        const today = dateKey(new Date())
        if (toKey >= today) {
          const rows = buildEntriesFor(loaded.templates, days, loaded.entryKeys, today)
          if (rows.length) {
            await repo.createEntries(rows)
            await load()
          }
        }
      }
    },

    clearAllData: async () => {
      await repo.clearAll()
      undoStack.current = []
      setUndoLabel(null)
      for (const c of DEFAULT_CATEGORIES) await repo.createCategory(c)
      await load()
    },
  }
}

/**
 * 把明细重算成汇总，覆盖写回，并删掉已经不该存在的行。
 *
 * 两个范围，故意不一样：
 *
 * **写**的范围要盖住**所有还存在的明细**，不能只盖保留期。清理只在打开 app
 * 时跑，所以完全可能积压：六周没开，那就有 42 天的明细堆着，
 * 其中最老的两周正要被删。只汇总保留期内的话，那两周直接蒸发。
 *
 * **删**的范围只能是保留期内。这一条是关键：一个日期在汇总里有行、
 * 明细里却没有，在保留期内意味着「那天的条目被删光了」（该清），
 * 在保留期外意味着「明细早就被清理掉了」（绝对不能删，那是仅存的历史）。
 * 同一个现象，两种完全相反的含义，只能靠日期分开。
 *
 * 只算到**今天**为止：未来那几天只有计划没有实际，先汇总进去的话
 * 「本周实际 0 小时、计划 40 小时」这种数字会一直挂着，等到那天再算就行。
 */
async function syncRollups(repo, cutoffKey, toKey) {
  const fromKey = dateKey(addDays(new Date(toKey), -ROLLUP_LOOKBACK_DAYS))
  if (fromKey > toKey) return

  const [entries, templates, existing] = await Promise.all([
    repo.listEntries(fromKey, toKey),
    repo.listTemplates(),
    repo.listRollups(cutoffKey, toKey),
  ])

  // 写：所有还有明细的日期
  const writeDates = [...new Set(entries.map((e) => e.date))]
  const fresh = buildRollups(entries, templates, writeDates)

  // 删：只在保留期内比对
  const keepDates = []
  for (let d = new Date(cutoffKey); dateKey(d) <= toKey; d = addDays(d, 1)) {
    keepDates.push(dateKey(d))
  }
  const stale = staleRollupKeys(existing, fresh, keepDates)

  if (fresh.length) await repo.saveRollups(fresh)
  if (stale.length) await repo.deleteRollups(stale)
  return { written: fresh.length, removed: stale.length }
}

function addWeeks(date, delta) {
  const d = new Date(date)
  d.setDate(d.getDate() + delta * 7)
  return d
}
