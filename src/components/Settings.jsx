import { useRef, useState } from 'react'
import { dateKey, fromDateKey } from '../lib/dates'
import { TYPES } from '../lib/schedule'
import { formatClock, parseClock } from '../lib/time'
import TimeFields from './TimeFields'
import ColorPicker from './ColorPicker'
import CategoryPicker from './CategoryPicker'
import Uncategorized from './Uncategorized'
import { colorOf } from '../lib/colors'
import { sortCategories } from '../lib/categories'
import { pick, tr, weekNameList, weekdayWord } from '../lib/i18n'
import Hint from './Hint'
import ModalBackdrop from './ModalBackdrop'
import { unwrapBackup } from '../lib/repo/local'


const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7]
/** 常用的重复预设 —— 三餐这种每天重复的，不用一个个点七下 */
const PRESETS = [
  { label: tr('每天'), days: EVERY_DAY },
  { label: tr('工作日'), days: [1, 2, 3, 4, 5] },
  { label: tr('周末'), days: [6, 7] },
]
const TYPE_LABELS = Object.fromEntries(
  Object.entries(TYPES).map(([k, v]) => [k, v.label]),
)
const PRIORITY_LABELS = { must: '必须', high: '重要', optional: '可选' }

const BLANK = {
  title: '',
  type: 'event',
  priority: null,
  min_duration_minutes: null,
  max_duration_minutes: null,
  recurrence: 'weekly',
  recurrence_days: [],
  start_time: '',
  end_time: '',
  color: null,
  category_id: null,
  keep_in_todo: false,
  is_active: true,
}

export default function Settings({ planner, onBack }) {
  const [draft, setDraft] = useState(null)

  const startNew = () => setDraft({ ...BLANK })
  const startEdit = (t) =>
    setDraft({
      ...t,
      start_time: t.start_time?.slice(0, 5) ?? '',
      end_time: t.end_time?.slice(0, 5) ?? '',
      recurrence_days: t.recurrence_days ?? [],
    })

  async function save(e) {
    e.preventDefault()
    const isTodo = draft.type === 'todo'
    const isEvent = draft.type === 'event'
    const payload = {
      title: draft.title.trim(),
      type: draft.type,
      priority: isTodo ? (draft.priority ?? 'optional') : null,
      min_duration_minutes: isTodo ? numOrNull(draft.min_duration_minutes) : null,
      max_duration_minutes: isTodo ? numOrNull(draft.max_duration_minutes) : null,
      recurrence: draft.type === 'habit' ? 'weekly' : draft.recurrence,
      // habit 每天重复，不给选周几
      recurrence_days: draft.type === 'habit' ? EVERY_DAY : draft.recurrence_days,
      start_time: isEvent ? draft.start_time || null : null,
      end_time: isEvent ? draft.end_time || null : null,
      color: draft.color ?? null,
      category_id: draft.category_id ?? null,
      keep_in_todo: isTodo ? Boolean(draft.keep_in_todo) : false,
      is_active: draft.is_active,
    }
    if (!payload.title || !payload.recurrence_days.length) return
    if (isEvent && !(payload.start_time && payload.end_time)) return
    if (draft.id) await planner.updateTemplate(draft.id, payload)
    else await planner.createTemplate(payload)
    setDraft(null)
  }

  return (
    <div className="settings">
      <div className="day-head">
        <button className="ghost" onClick={onBack}>{tr('‹ 回到周视图')}</button>
        <h1>{tr('设置')}</h1>
        <span className="spacer" />
        <button className="primary" onClick={startNew}>{tr('＋ 新建模板')}</button>
      </div>


      <section className="card">
        <h2>{tr('重复模板')}</h2>
        {planner.templates.length === 0 ? (
          <p className="muted">{tr('还没有模板。建一个之后，每周的日程就会自动生成。')}</p>
        ) : (
          <div className="table-scroll">
          <table className="tpl-table">
            <thead>
              <tr>
                <th>{tr('标题')}</th>
                <th>{tr('类型')}</th>
                <th>{tr('重复')}</th>
                <th>{tr('时间')}</th>
                <th>{tr('状态')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {planner.templates.map((t) => (
                <tr key={t.id} className={t.is_active ? '' : 'inactive'}>
                  {/* 点标题就是编辑。「编辑」按钮在最后一列，手机上这张表
                      要横着滚到底才够得着 —— 而改模板时间是这一页最常做的事 */}
                  <td>
                    <span
                      className="row-dot"
                      style={{ background: colorOf(t.color).dot }}
                      aria-hidden="true"
                    />
                    <button className="link-btn" onClick={() => startEdit(t)} title={tr('点标题改这条')}>
                      {t.title}
                    </button>
                  </td>
                  <td>
                    {tr(TYPE_LABELS[t.type])}
                    {t.priority && (
                      <span className="muted small"> · {tr(PRIORITY_LABELS[t.priority])}</span>
                    )}
                  </td>
                  <td className="small">{describeRecurrence(t)}</td>
                  <td className="small">
                    {t.start_time
                      ? `${t.start_time.slice(0, 5)}–${(t.end_time ?? '').slice(0, 5)}`
                      : '—'}
                  </td>
                  <td className="small">{t.is_active ? tr('启用') : tr('停用')}</td>
                  <td className="row-gap">
                    <button className="ghost" onClick={() => startEdit(t)}>{tr('编辑')}</button>
                    <button
                      className="ghost"
                      onClick={() =>
                        planner.updateTemplate(t.id, { is_active: !t.is_active })
                      }
                    >
                      {t.is_active ? tr('停用') : tr('启用')}
                    </button>
                    <button
                      className="ghost danger"
                      onClick={() => planner.deleteTemplate(t.id)}
                    >{tr('删除')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
        <p className="muted small">{tr('停用只是不再生成新日程，历史记录会保留。')}</p>
        <Hint>{tr('点标题就能改这条模板，不用横着滚到最后去找「编辑」。')}</Hint>
      </section>

      <Categories planner={planner} />

      <Uncategorized planner={planner} />

      <SpecialDays planner={planner} />

      <LocalData planner={planner} />

      {draft && (
        <ModalBackdrop onClose={() => setDraft(null)}>
          <form
            className="card modal wide"
            onClick={(e) => e.stopPropagation()}
            onSubmit={save}
          >
            <h2>{draft.id ? tr('编辑模板') : tr('新建模板')}</h2>

            <label htmlFor="tpl-title">{tr('标题')}</label>
            <input
              id="tpl-title"
              value={draft.title}
              autoFocus
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />

            <div className="field-row">
              <div>
                <label htmlFor="tpl-type">{tr('类型')}</label>
                <select
                  id="tpl-type"
                  value={draft.type}
                  onChange={(e) => {
                    const type = e.target.value
                    setDraft({
                      ...draft,
                      type,
                      recurrence_days:
                        type === 'habit' ? EVERY_DAY : draft.recurrence_days,
                      start_time: type === 'event' ? draft.start_time : '',
                      end_time: type === 'event' ? draft.end_time : '',
                    })
                  }}
                >
                  {Object.entries(TYPE_LABELS).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              {draft.type !== 'habit' && (
              <div>
                <label htmlFor="tpl-rec">{tr('重复方式')}</label>
                <select
                  id="tpl-rec"
                  value={draft.recurrence}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      recurrence: e.target.value,
                      recurrence_days: [],
                    })
                  }
                >
                  <option value="weekly">{tr('每周')}</option>
                  <option value="monthly">{tr('每月')}</option>
                </select>
              </div>
              )}
            </div>

            <p className="muted small">{tr(TYPES[draft.type].hint)}</p>

            {draft.type === 'habit' ? (
              <p className="muted small">{tr('习惯每天重复，不用选周几。')}</p>
            ) : (
            <>
            <label>{draft.recurrence === 'weekly' ? tr('周几') : tr('每月几号')}</label>
            {draft.recurrence === 'weekly' && (
              <div className="day-toggles presets">
                {PRESETS.map((p) => (
                  <button
                    type="button"
                    key={p.label}
                    className="toggle"
                    onClick={() => setDraft({ ...draft, recurrence_days: p.days })}
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="toggle"
                  onClick={() => setDraft({ ...draft, recurrence_days: [] })}
                >{tr('清空')}</button>
              </div>
            )}
            <div className="day-toggles">
              {(draft.recurrence === 'weekly'
                ? [1, 2, 3, 4, 5, 6, 7]
                : Array.from({ length: 31 }, (_, i) => i + 1)
              ).map((d) => (
                <button
                  type="button"
                  key={d}
                  className={`toggle${draft.recurrence_days.includes(d) ? ' on' : ''}`}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      recurrence_days: draft.recurrence_days.includes(d)
                        ? draft.recurrence_days.filter((x) => x !== d)
                        : [...draft.recurrence_days, d].sort((a, b) => a - b),
                    })
                  }
                >
                  {draft.recurrence === 'weekly' ? weekNameList()[d - 1] : d}
                </button>
              ))}
            </div>
            </>
            )}

            {draft.type === 'event' && (
              <TemplateTime draft={draft} setDraft={setDraft} />
            )}

            <CategoryPicker
              value={draft.category_id}
              categories={planner.categories}
              onChange={(category_id) => setDraft({ ...draft, category_id })}
              label={tr('分类（统计按它汇总）')}
            />

            <ColorPicker
              value={draft.color}
              onChange={(color) => setDraft({ ...draft, color })}
            />

            {draft.type === 'todo' && (
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={Boolean(draft.keep_in_todo)}
                  onChange={(e) => setDraft({ ...draft, keep_in_todo: e.target.checked })}
                />{tr('排进时间轴后，仍然留在 To do 列表里')}</label>
            )}

            {draft.type === 'todo' && (
              <div className="field-row">
                <div>
                  <label htmlFor="tpl-min">{tr('最短（分钟）')}</label>
                  <input
                    id="tpl-min"
                    inputMode="numeric"
                    value={draft.min_duration_minutes ?? ''}
                    placeholder="--"
                    onChange={(e) =>
                      setDraft({ ...draft, min_duration_minutes: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label htmlFor="tpl-max">{tr('最长（分钟）')}</label>
                  <input
                    id="tpl-max"
                    inputMode="numeric"
                    value={draft.max_duration_minutes ?? ''}
                    placeholder="--"
                    onChange={(e) =>
                      setDraft({ ...draft, max_duration_minutes: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label htmlFor="tpl-prio">{tr('优先级')}</label>
                  <select
                    id="tpl-prio"
                    value={draft.priority ?? 'optional'}
                    onChange={(e) => setDraft({ ...draft, priority: e.target.value })}
                  >
                    {Object.entries(PRIORITY_LABELS).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="modal-actions">
              <span className="spacer" />
              <button type="button" className="ghost" onClick={() => setDraft(null)}>{tr('取消')}</button>
              <button type="submit" className="primary">{tr('保存')}</button>
            </div>
          </form>
        </ModalBackdrop>
      )}
    </div>
  )
}

/**
 * 分类管理。
 *
 * 只给「停用」不给「删除」：分类是统计的维度，删掉会让那段历史无处可归。
 * 停用之后不再出现在选择器里，但已有条目照常解析、统计照常算。
 */
function Categories({ planner }) {
  const [draft, setDraft] = useState(null)
  const list = sortCategories(planner.categories)

  async function save(e) {
    e.preventDefault()
    const name = draft.name.trim()
    if (!name) return
    const payload = {
      name,
      color: draft.color ?? null,
      sort_order: Number(draft.sort_order) || 0,
      is_fixed: Boolean(draft.is_fixed),
    }
    if (draft.id) await planner.updateCategory(draft.id, payload)
    else await planner.createCategory({ ...payload, is_active: true })
    setDraft(null)
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>{tr('分类')}</h2>
        <button
          onClick={() =>
            setDraft({ name: '', color: null, sort_order: (list.at(-1)?.sort_order ?? 0) + 10 })
          }
        >{tr('＋ 新建分类')}</button>
      </div>

      {list.length === 0 ? (
        <p className="muted">{tr('还没有分类。')}</p>
      ) : (
        <div className="table-scroll">
          <table className="tpl-table">
            <thead>
              <tr>
                <th>{tr('名称')}</th>
                <th>{tr('排序')}</th>
                <th>{tr('状态')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={c.is_active ? '' : 'inactive'}>
                  <td>
                    <span
                      className="row-dot"
                      style={{ background: colorOf(c.color).dot }}
                      aria-hidden="true"
                    />
                    <button className="link-btn" onClick={() => setDraft({ ...c })} title={tr('点名字改这条')}>
                      {c.name}
                    </button>
                  </td>
                  <td className="small">{c.sort_order}</td>
                  <td className="small">
                    {c.is_active ? tr('启用') : tr('停用')}
                    {c.is_fixed && <span className="muted"> · {tr('固定')}</span>}
                  </td>
                  <td className="row-gap">
                    <button className="ghost" onClick={() => setDraft({ ...c })}>{tr('编辑')}</button>
                    <button
                      className="ghost"
                      onClick={() =>
                        planner.updateCategory(c.id, { is_active: !c.is_active })
                      }
                    >
                      {c.is_active ? tr('停用') : tr('启用')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="muted small">{tr('统计按分类汇总，不按标题 ——「地铁上班」和「打车回家」是两个标题、同一类。 分类的颜色会被模板和条目继承（自己另外选了就以自己的为准）。')}<b>{tr('只能停用不能删')}</b>{tr('：删掉会让那段历史无处可归。')}</p>

      {draft && (
        <ModalBackdrop onClose={() => setDraft(null)}>
          <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
            <h2>{draft.id ? tr('修改分类') : tr('新建分类')}</h2>
            <label htmlFor="cat-name">{tr('名称')}</label>
            <input
              id="cat-name"
              value={draft.name}
              autoFocus
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="Sleep / Work / …"
            />
            <label htmlFor="cat-sort">{tr('排序（小的在前）')}</label>
            <input
              id="cat-sort"
              inputMode="numeric"
              value={draft.sort_order}
              onChange={(e) => setDraft({ ...draft, sort_order: e.target.value })}
            />
            <ColorPicker
              value={draft.color}
              onChange={(color) => setDraft({ ...draft, color })}
            />
            {/* 睡觉、上班这些改不动的勾上，统计页就能换成「占自由时间多少」。
                不按名字猜：同样叫「学习」，对学生是固定开销，对上班族不是 */}
            <label className="inline-check">
              <input
                type="checkbox"
                checked={Boolean(draft.is_fixed)}
                onChange={(e) => setDraft({ ...draft, is_fixed: e.target.checked })}
              />{tr('固定开销（睡眠、工作这类改不动的）')}</label>
            <p className="muted small">{tr('勾上之后，统计的「明细」里可以切换成「占自由时间」—— 分母只算没勾的那几类。')}</p>
            <div className="modal-actions">
              <span className="spacer" />
              <button type="button" className="ghost" onClick={() => setDraft(null)}>{tr('取消')}</button>
              <button type="submit" className="primary">{tr('保存')}</button>
            </div>
          </form>
        </ModalBackdrop>
      )}
    </section>
  )
}

function SpecialDays({ planner }) {
  const [date, setDate] = useState(dateKey(new Date()))
  const [label, setLabel] = useState('')

  return (
    <section className="card">
      <h2>{tr('特殊日')}</h2>
      <div className="field-row">
        <div>
          <label htmlFor="sd-date">{tr('日期')}</label>
          <input
            id="sd-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="grow">
          <label htmlFor="sd-label">{tr('标记')}</label>
          <input
            id="sd-label"
            value={label}
            placeholder={tr('专注学习 / 禅修 …')}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>
        <button
          className="primary"
          onClick={async () => {
            if (!label.trim()) return
            await planner.setSpecialDay(date, label.trim())
            await planner.goToDate(fromDateKey(date))
            setLabel('')
          }}
        >{tr('标记')}</button>
      </div>
      {planner.specialDays.length > 0 && (
        <ul className="sd-list">
          {planner.specialDays.map((s) => (
            <li key={s.id}>
              <span>
                {s.date} · {s.label}
              </span>
              <button className="ghost" onClick={() => planner.setSpecialDay(s.date, '')}>{tr('取消')}</button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{tr('这里只列出当前这一周的标记。')}</p>
    </section>
  )
}

/**
 * 本地数据管理：JSON 备份导出 / 导入、载入示例数据、清空全部数据。
 *
 * 所有数据都在浏览器的 localStorage 里，不会上传到任何服务器；
 * 换设备、清浏览器缓存前，从这里导出一个 JSON 文件即可。
 */
function LocalData({ planner }) {
  const fileRef = useRef(null)
  const [notice, setNotice] = useState(null) // { text, isError }
  const [confirm, setConfirm] = useState(null) // { kind: 'import' | 'sample' | 'clear', payload? }
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [pasteError, setPasteError] = useState(null)

  async function handleExport() {
    setNotice(null)
    try {
      const backup = await planner.exportBackup()
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json;charset=utf-8',
      })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `weekly-planner-backup-${dateKey(new Date())}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(a.href)
      setNotice({ text: tr('已导出本地数据备份。'), isError: false })
    } catch (e) {
      setNotice({ text: e?.message ?? String(e), isError: true })
    }
  }

  function prepareImport(text) {
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      return { error: tr('JSON 不完整或格式有误（如果从网页复制被截断，请改用「下载 JSON」再导入）。') }
    }
    const unwrapped = unwrapBackup(parsed)
    if (!unwrapped) {
      return { error: tr('备份文件格式不对，请选择本应用导出的 JSON 文件。') }
    }
    const source = unwrapped.data
    return {
      confirm: {
        kind: 'import',
        payload: parsed,
        summary: {
          templates: source.templates?.length ?? 0,
          entries: source.schedule_entries?.length ?? 0,
          habits: source.habits_log?.length ?? 0,
          rollups: source.daily_rollup?.length ?? 0,
        },
      },
    }
  }

  async function handleFileChange(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setNotice(null)
    const text = await file.text()
    const res = prepareImport(text)
    if (res.error) setNotice({ text: res.error, isError: true })
    else setConfirm(res.confirm)
  }

  function handlePasteSubmit(e) {
    e.preventDefault()
    setPasteError(null)
    const trimmed = pasteText.trim()
    if (!trimmed) return
    const res = prepareImport(trimmed)
    if (res.error) {
      setPasteError(res.error)
      return
    }
    setPasteOpen(false)
    setPasteText('')
    setConfirm(res.confirm)
  }

  async function runConfirm() {
    if (!confirm) return
    const action = confirm
    setConfirm(null)
    setNotice(null)
    try {
      if (action.kind === 'import') {
        await planner.importBackup(action.payload)
        setNotice({ text: tr('备份已导入。'), isError: false })
      } else if (action.kind === 'sample') {
        await planner.loadSampleData()
        setNotice({ text: tr('已载入示例数据。'), isError: false })
      } else if (action.kind === 'clear') {
        await planner.clearAllData()
        setNotice({ text: tr('已清空全部本地数据。'), isError: false })
      }
    } catch (e) {
      setNotice({
        text:
          e?.message === 'INVALID_BACKUP'
            ? tr('备份文件格式不对，请选择本应用导出的 JSON 文件。')
            : (e?.message ?? String(e)),
        isError: true,
      })
    }
  }

  const hasData = planner.templates.length > 0 || planner.entries.length > 0

  return (
    <section className="card">
      <h2>{tr('本地数据')}</h2>
      <p className="muted small">
        {tr('所有日程、模板、打卡和统计都保存在当前浏览器的本地存储里，完全离线可用，不上传服务器。清理浏览器站点数据会清空记录，换设备或定期留底请导出 JSON 备份。')}
      </p>

      <div className="row-gap">
        <button type="button" onClick={handleExport}>
          {tr('导出备份 (JSON)')}
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          {tr('导入备份')}
        </button>
        <button
          type="button"
          onClick={() => {
            setPasteError(null)
            setPasteText('')
            setPasteOpen(true)
          }}
        >
          {tr('粘贴 JSON 导入')}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() =>
            hasData ? setConfirm({ kind: 'sample' }) : planner.loadSampleData().then(() => setNotice({ text: tr('已载入示例数据。'), isError: false }))
          }
        >
          {tr('载入示例数据')}
        </button>
        <button
          type="button"
          className="ghost danger"
          onClick={() => setConfirm({ kind: 'clear' })}
        >
          {tr('清空数据')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          onChange={handleFileChange}
          hidden
        />
      </div>

      {notice && (
        <p className={`small ${notice.isError ? 'error-text' : 'muted'}`}>{notice.text}</p>
      )}

      {pasteOpen && (
        <ModalBackdrop onClose={() => setPasteOpen(false)}>
          <form
            className="card modal wide"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handlePasteSubmit}
          >
            <h2>{tr('粘贴 JSON 导入')}</h2>
            <p className="muted small">
              {tr('把完整的 JSON 备份（或 Supabase SQL Editor 复制的完整 JSON）粘贴到下面，不用先存成文件。')}
            </p>
            <textarea
              rows={8}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder='{"app":"weekly-planner","data":{...}}'
              autoFocus
            />
            {pasteError && <p className="small error-text">{pasteError}</p>}
            <div className="modal-actions">
              <span className="spacer" />
              <button type="button" className="ghost" onClick={() => setPasteOpen(false)}>
                {tr('取消')}
              </button>
              <button type="submit" className="primary" disabled={!pasteText.trim()}>
                {tr('下一步')}
              </button>
            </div>
          </form>
        </ModalBackdrop>
      )}

      {confirm && (
        <ModalBackdrop onClose={() => setConfirm(null)}>
          <div className="card modal" onClick={(e) => e.stopPropagation()}>
            <h2>
              {confirm.kind === 'import'
                ? tr('确认导入备份')
                : confirm.kind === 'sample'
                  ? tr('确认载入示例数据')
                  : tr('确认清空全部数据')}
            </h2>
            {confirm.kind === 'import' && (
              <p className="small">
                {pick(
                  () =>
                    `将覆盖当前浏览器里的所有数据。备份包含 ${confirm.summary.templates} 个模板、${confirm.summary.entries} 条日程、${confirm.summary.habits} 条打卡记录、${confirm.summary.rollups} 条统计汇总。`,
                  () =>
                    `This will replace all data currently in this browser. The backup contains ${confirm.summary.templates} templates, ${confirm.summary.entries} entries, ${confirm.summary.habits} habit logs, and ${confirm.summary.rollups} stat rollups.`,
                )}
              </p>
            )}
            {confirm.kind === 'sample' && (
              <p className="small">
                {tr('载入示例数据会覆盖当前已有的模板与日程。如需保留现有记录，请先导出备份。')}
              </p>
            )}
            {confirm.kind === 'clear' && (
              <p className="small">
                {tr('这将删除当前浏览器里的所有模板、日程、打卡和统计历史，且无法撤销。建议先导出备份。')}
              </p>
            )}
            <div className="modal-actions">
              <span className="spacer" />
              <button type="button" className="ghost" onClick={() => setConfirm(null)}>
                {tr('取消')}
              </button>
              <button
                type="button"
                className={confirm.kind === 'clear' ? 'danger' : 'primary'}
                onClick={runConfirm}
              >
                {confirm.kind === 'import'
                  ? tr('导入')
                  : confirm.kind === 'sample'
                    ? tr('载入')
                    : tr('确认清空')}
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}
    </section>
  )
}

/** 模板上的时间也用手打 + 时长联动，跟条目编辑保持一致。 */
function TemplateTime({ draft, setDraft }) {
  const value = {
    start: parseClock(draft.start_time),
    end: parseClock(draft.end_time),
    duration:
      parseClock(draft.start_time) !== null && parseClock(draft.end_time) !== null
        ? parseClock(draft.end_time) - parseClock(draft.start_time)
        : null,
  }
  const apply = (next) =>
    setDraft({
      ...draft,
      start_time: next.start === null ? '' : formatClock(next.start),
      end_time: next.end === null ? '' : formatClock(next.end),
    })

  return (
    <TimeFields
      id="tpl"
      label={tr('时间')}
      value={value}
      onChange={apply}
      hint={tr('填两个就行。9 / 930 / 9:30 都认，时长可以写 90 或 1.5h。')}
    />
  )
}

function numOrNull(v) {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function describeRecurrence(t) {
  const days = t.recurrence_days ?? []
  if (!days.length) return '—'
  return t.recurrence === 'weekly'
    ? days.map((d) => weekdayWord(d)).join(' ')
    : days.map((d) => pick(() => `${d} 号`, () => `day ${d}`)).join(' ')
}
