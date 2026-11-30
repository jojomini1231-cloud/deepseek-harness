/**
 * Derives the workspace browser tree from caller-projected Workspace and
 * Session order. Unassigned Sessions trail under Ungrouped; only the selected
 * blank Session remains visible.
 */
import {
  type SessionListState, type SessionSearchResultItem, type SessionSummary,
} from '@deepseek-ai/dsh-api-session-controller/client'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {
  SessionStatusSnapshot,
} from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { TextSearchIndex, type SearchKeys } from '@deepseek-ai/dsh-util-text-search'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import { workspaceTitleOf } from '@deepseek-ai/dsh-util-workspace-path'

/** Group key for Sessions outside every Workspace. */
export const UNGROUPED_KEY = ''

/**
 * Group key for the synthetic temporary-workspace bucket. A sentinel no
 * Workspace id (a uuid) and no {@link UNGROUPED_KEY} can spell.
 */
export const TEMPORARY_KEY = '__temporary__'

/**
 * Which section a group row represents; decides its label and available
 * actions. The Temporary section is not one of these: it renders its own flat
 * run of rows under its own header rather than a Workspace-style group row.
 */
export type GroupKind = 'workspace' | 'ungrouped'

/**
 * Resolve the Workspace browser group that owns one Session.
 * @param workspaces - authoritative Workspace membership.
 * @param sessionId - Session whose browser group is required.
 * @param temporarySessionIds - registry-global temporary set; a member is grouped under {@link TEMPORARY_KEY}.
 * @returns owning Workspace id, {@link TEMPORARY_KEY}, or {@link UNGROUPED_KEY} when neither accounts for it.
 */
export function owningGroupKey(
  workspaces: readonly WorkspaceView[],
  sessionId: SessionId,
  temporarySessionIds: readonly SessionId[] = [],
): string {
  if (temporarySessionIds.includes(sessionId)) return TEMPORARY_KEY
  return (workspaces.find(workspace => workspace.sessionIds.includes(sessionId))
    ?.workspaceId as string | undefined) ?? UNGROUPED_KEY
}

/** Pending interaction kinds with dedicated Workspace-row presentation. */
export type SessionPendingInteractionStatus = 'approval' | 'plan-review' | 'question'
/** Unified UI status by Session, as the tree derivations consume it. */
export type SessionStatuses = SessionStatusSnapshot

/**
 * Resolve the browser row that represents the main view's Session.
 * @param list - sessions list snapshot; `mainView` retention marks the viewed Session.
 * @returns the viewed Session, or, for a subagent or side Session, the first ancestor of neither origin reached
 *   through `list`; a missing parent or a lineage cycle stops at the last such Session reached.
 */
export function currentRowSessionId(list: SessionListState): SessionId | undefined {
  let session = Object.values(list.byId).find(row => (row.retainedBy.mainView ?? 0) > 0)
  const seen = new Set<SessionId>()
  while ((session?.origin === 'subagent' || session?.origin === 'side') && session.parentId !== undefined && !seen.has(session.id)) {
    seen.add(session.id)
    const parent: SessionSummary | undefined = list.byId[session.parentId]
    if (parent === undefined) break
    session = parent
  }
  return session?.id
}

/** One top-level session row in a group or the flat list. */
export interface SessionNode {
  id: SessionId
  /** Stored title, or empty; the renderer localizes blank and unnamed row labels. */
  title: string
  /** The provisional blank session (renderer shows the localized New Session title). */
  blank: boolean
  /** A Session-scoped UI consumer is awaiting this user. */
  pendingInteraction?: SessionPendingInteractionStatus
  running: boolean
  /** Running direct children in the loaded subagent catalog. */
  runningSubagentCount: number
  /** Host-confirmed unread completion or explicit unread mark. */
  completed: boolean
  /** Latest unread completion ended with an execution error. */
  failed: boolean
  /** In the registry-global pin set: leads its section, reorderable only among pinned rows. */
  pinned: boolean
  /** In the registry-global archive set: shown grayed in place and not openable. */
  archived: boolean
  /**
   * In the registry-global temporary set: the row may be deleted permanently,
   * because the Host owns a Session-local directory for it.
   */
  temporary: boolean
  updatedAt: number
  /** Workspace root the Session works in; absent when the Host reports none or an empty path. */
  cwd?: string
}

/** Session order selected by the Workspace browser. */
export type SessionOrderBy = 'manual' | 'updated'

/** One workspace group section: header row facts + visible top-level session rows. */
export interface GroupNode {
  /** Group key: a Workspace id or {@link UNGROUPED_KEY}. */
  key: string
  /** Which section this row is; decides its label and available actions. */
  kind: GroupKind
  /** Backing Workspace id; absent for the ungrouped bucket. */
  workspaceId: WorkspaceId | undefined
  cwd: string | undefined
  /** Workspace creation time (epoch ms); absent for the ungrouped bucket. */
  createdAt: number | undefined
  label: string
  /** Total visible sessions in the group. */
  sessionCount: number
  expanded: boolean
  /** The group contains the selected session (active folder tint; supplied here so the renderer never scans). */
  containsCurrent: boolean
  /** Visible session rows (empty while the group is folded). */
  sessions: readonly SessionNode[]
}

/** One flat search row combining list metadata with an optional content match. */
export interface SearchResultNode {
  id: SessionId
  title: string
  workspace: string
  /** A Session-scoped UI consumer is awaiting this user. */
  pendingInteraction?: SessionPendingInteractionStatus
  running: boolean
  /** Running direct children in the loaded subagent catalog. */
  runningSubagentCount: number
  /** Host-confirmed unread completion or explicit unread mark. */
  completed: boolean
  /** Latest unread completion ended with an execution error. */
  failed: boolean
  /** In the registry-global archive set: shown grayed and not openable. */
  archived: boolean
  snippet?: string
}

/** Bounded merged search projection plus the refine-query hint bit. */
export interface SearchResultSet {
  items: readonly SearchResultNode[]
  hasMore: boolean
}

/** Viewing state consumed by the derivation. */
export interface TreeView {
  expandedGroups: readonly string[]
  /** Browser-local order for Sessions without a backing Workspace account. */
  ungroupedOrder?: readonly string[]
}

interface Group {
  key: string
  kind: GroupKind
  workspaceId: WorkspaceId | undefined
  cwd: string | undefined
  createdAt: number | undefined
  label: string
  sessions: SessionSummary[]
}

/**
 * Directory display label: basename of the path (both separators accepted).
 * Ungrouped-bucket fallback for surfaces without a workspace title.
 * @param cwd - directory path, or undefined for the ungrouped bucket.
 * @returns basename, the raw cwd when it has no basename, or an empty ungrouped marker.
 */
export function workspaceLabel(cwd: string | undefined): string {
  if (cwd === undefined || cwd === '') return ''
  const base = workspaceTitleOf(cwd)
  return base !== '' ? base : cwd
}

/**
 * Project known account members by current Session recency.
 * @param sessionIds - authoritative account membership.
 * @param summaries - current Session summaries; members without a summary are omitted until it arrives.
 * @returns known members newest first, with Session identity as the deterministic tie-break.
 */
export function orderByRecency(
  sessionIds: readonly SessionId[],
  summaries: SessionListState['byId'],
): SessionId[] {
  return sessionIds.flatMap((id) => {
    const summary = summaries[id]
    if (summary === undefined) return []
    return [{ id, rank: summary.updatedAt }]
  })
    .sort((a, b) => {
      if (a.rank !== b.rank) return b.rank - a.rank
      return a.id < b.id ? -1 : 1
    })
    .map(member => member.id)
}

/**
 * Reconcile a browser-local manual order with current account membership.
 * Saved entries retain their relative order; new ordinary members follow them by recency.
 * @param memberIds - authoritative account membership.
 * @param savedOrder - previously saved browser-local order.
 * @param summaries - current Session metadata; unknown new members wait for their summaries.
 * @param rowState - global pin and archive membership; only account members can supplement the order.
 * @returns saved relative positions plus missing members ordered by pin, recency, and archive status.
 */
export function reconcileManualOrder(
  memberIds: readonly SessionId[],
  savedOrder: readonly string[] | undefined,
  summaries: SessionListState['byId'],
  rowState?: Pick<SessionRowState, 'pinnedSessionIds' | 'archivedSessionIds'>,
): SessionId[] {
  const members = new Map(memberIds.map(id => [id as string, id]))
  const included = new Set<string>()
  const ordered: SessionId[] = []
  for (const key of savedOrder ?? []) {
    const id = members.get(key)
    if (id === undefined || included.has(key)) continue
    ordered.push(id)
    included.add(key)
  }
  const archived = new Set(rowState?.archivedSessionIds)
  const pins: SessionId[] = []
  for (const sessionId of rowState?.pinnedSessionIds ?? []) {
    const id = members.get(sessionId)
    if (id === undefined || included.has(id) || archived.has(id) || summaries[id] === undefined) continue
    pins.push(id)
    included.add(id)
  }
  const ordinary: SessionId[] = []
  const archives: SessionId[] = []
  for (const id of orderByRecency([...members.values()].filter(id => !included.has(id)), summaries)) {
    if (archived.has(id)) archives.push(id)
    else ordinary.push(id)
  }
  return [...pins, ...ordered, ...ordinary, ...archives]
}

/**
 * Keep the selected provisional New Session ahead of either base order.
 * @param order - recency or reconciled manual order.
 * @param currentBlank - selected blank Session in this account, when present.
 * @returns a copy with the selected blank first and no duplicate slot.
 */
export function pinCurrentBlank(
  order: readonly SessionId[],
  currentBlank: SessionId | undefined,
): SessionId[] {
  if (currentBlank === undefined) return [...order]
  return [currentBlank, ...order.filter(id => id !== currentBlank)]
}

/**
 * Archived-row visibility choice: the default hides archived rows, `show`
 * mixes them into their kept slots, and `only` restricts the view (and
 * search) to archived rows.
 */
export type ArchivedFilter = 'default' | 'show' | 'only'

/**
 * Ordinary sessions are visible; among blank sessions, only the current one
 * is visible. Subagent children use their parent header catalog, and side
 * conversations open from their source Session's right Sidebar; archived
 * sessions follow the archived filter, while their accounting slots remain
 * either way so unarchiving restores position.
 */
function sessionVisible(
  session: SessionSummary,
  current: SessionId | undefined,
  archived: ReadonlySet<SessionId>,
  archivedFilter: ArchivedFilter,
): boolean {
  if (session.origin === 'subagent' || session.origin === 'side') return false
  if (session.blank && session.id !== current) return false
  switch (archivedFilter) {
    case 'default':
      return !archived.has(session.id)
    case 'show':
      return true
    case 'only':
      return archived.has(session.id)
    /* v8 ignore next 2 -- closed-union backstop; only reached if the filter is forged */
    default:
      return assertNever(archivedFilter)
  }
}

/** Registry-global row state consumed by every tree derivation. */
export interface SessionRowState {
  /** Registry-global pin ids; pinned rows lead their section in the local order. */
  pinnedSessionIds: readonly SessionId[]
  /** Archive set; members keep their slots and show grayed while visible. */
  archivedSessionIds: readonly SessionId[]
  /** Registry-global temporary set; members group under the temporary bucket. */
  temporarySessionIds: readonly SessionId[]
  /** Archived-row visibility choice applied to lists and search alike. */
  archivedFilter: ArchivedFilter
}

/**
 * Keep the visible New Session placeholder first, then partition pinned and
 * ordinary rows without changing either partition's caller order.
 */
function sectionMembers(
  members: readonly SessionSummary[],
  pinned: ReadonlySet<SessionId>,
  archived: ReadonlySet<SessionId>,
): SessionSummary[] {
  const placeholders: SessionSummary[] = []
  const leading: SessionSummary[] = []
  const rest: SessionSummary[] = []
  for (const member of members) {
    if (member.blank) placeholders.push(member)
    else if (!archived.has(member.id) && pinned.has(member.id)) leading.push(member)
    else rest.push(member)
  }
  return [...placeholders, ...leading, ...rest]
}

/**
 * A blank session is the selected Workspace's provisional New Session row;
 * its canonical title never enters search (blank rows are query-excluded)
 * and the renderer localizes its display label. Unnamed history also yields an
 * empty title for localization and does not match a directory-name title search.
 */
function sessionTitle(session: SessionSummary): string {
  return session.blank ? '' : (session.title?.trim() ?? '')
}

/** Build one group without projecting session lineage into presentation. */
function buildGroup(
  key: string,
  kind: GroupKind,
  workspaceId: WorkspaceId | undefined,
  cwd: string | undefined,
  createdAt: number | undefined,
  label: string,
  members: readonly SessionSummary[],
): Group {
  return { key, kind, workspaceId, cwd, createdAt, label, sessions: [...members] }
}

/** Apply a stored bucket order and append newly loose Sessions by recency. */
function orderedBucket(
  members: readonly SessionSummary[],
  stored: readonly string[] | undefined,
  summaries: SessionListState['byId'],
): SessionSummary[] {
  const byId = new Map(members.map(session => [session.id as string, session]))
  const ids = stored === undefined
    ? orderByRecency(members.map(session => session.id), summaries)
    : reconcileManualOrder(members.map(session => session.id), stored, summaries)
  return ids.flatMap((id) => {
    const session = byId.get(id)
    /* v8 ignore next -- ids are projected exclusively from the members used to build byId. */
    return session === undefined ? [] : [session]
  })
}

/** One scan of Workspace membership, shared by the Workspace groups and the Temporary section. */
interface GroupScan {
  /** Real-Workspace groups in caller order, members already filtered by the caller's filter. */
  workspaces: Group[]
  /** Sessions outside every Workspace, before any archive filtering. */
  loose: SessionSummary[]
}

/**
 * Compute the Workspace groups and the loose Session set once, so the Workspace
 * groups and the separately-derived Temporary section agree on which Sessions
 * are loose, and a Workspace whose summary has not landed yet stays accounted
 * for rather than falling through as loose. `loose` is returned unfiltered so
 * each section applies its own archive filter independently; the Workspace
 * groups do use the caller's filter, since only the Workspace section reads them.
 * A Session in the temporary set is excluded from its Workspace group: the
 * Temporary section owns it, and rendering it in both would duplicate the row.
 */
function scanGroups(
  list: SessionListState,
  workspaces: readonly WorkspaceView[],
  archived: ReadonlySet<SessionId>,
  archivedFilter: ArchivedFilter,
  temporary: ReadonlySet<SessionId>,
): GroupScan {
  const current = currentRowSessionId(list)
  const accounted = new Set<SessionId>()
  const groups: Group[] = []
  for (const workspace of workspaces) {
    const members: SessionSummary[] = []
    for (const id of workspace.sessionIds) {
      const summary = list.byId[id]
      if (summary === undefined) continue // account may lead the list pull; the row appears when the summary lands
      accounted.add(id)
      if (temporary.has(id)) continue
      if (!sessionVisible(summary, current, archived, archivedFilter)) continue
      members.push(summary)
    }
    // The archived-only view lists archives, not the Workspace inventory, so
    // a Workspace without archived Sessions contributes no group.
    if (archivedFilter === 'only' && members.length === 0) continue
    groups.push(buildGroup(
      workspace.workspaceId, 'workspace', workspace.workspaceId, workspace.path,
      Date.parse(workspace.createdAt), workspace.title, members,
    ))
  }
  const loose = list.ids
    .map(id => list.byId[id])
    .filter((s): s is SessionSummary => s !== undefined && !accounted.has(s.id))
  return { workspaces: groups, loose }
}

/**
 * Sessions outside every Workspace, split into the temporary set and the
 * browser-local strays under one archive filter. `loose` arrives unfiltered
 * from {@link scanGroups}, so this is where each section's filter applies.
 */
function looseBuckets(
  list: SessionListState,
  loose: readonly SessionSummary[],
  temporary: ReadonlySet<SessionId>,
  archived: ReadonlySet<SessionId>,
  archivedFilter: ArchivedFilter,
): { temporary: SessionSummary[]; stray: SessionSummary[] } {
  const current = currentRowSessionId(list)
  const visible = loose.filter(session => sessionVisible(session, current, archived, archivedFilter))
  return {
    temporary: visible.filter(session => temporary.has(session.id)),
    stray: visible.filter(session => !temporary.has(session.id)),
  }
}

/**
 * Group Sessions by Workspace: one group per caller-ordered entity, with
 * members resolved from caller-ordered sessionIds. Sessions outside every
 * Workspace trail in the browser-local Ungrouped order, which falls back to
 * recency before that order is initialized. The temporary bucket is derived
 * separately by {@link deriveTemporaryMemberIds}, so it never appears here.
 */
function groupByWorkspace(
  list: SessionListState,
  workspaces: readonly WorkspaceView[],
  archived: ReadonlySet<SessionId>,
  archivedFilter: ArchivedFilter,
  temporary: ReadonlySet<SessionId>,
  ungroupedOrder: readonly string[] | undefined,
): Group[] {
  const scan = scanGroups(list, workspaces, archived, archivedFilter, temporary)
  const stray = orderedBucket(
    looseBuckets(list, scan.loose, temporary, archived, archivedFilter).stray, ungroupedOrder, list.byId,
  )
  if (stray.length === 0) return scan.workspaces
  return [...scan.workspaces, buildGroup(
    UNGROUPED_KEY, 'ungrouped', undefined, undefined, undefined, '', stray,
  )]
}

/** Keep navigation presentation independent from domain-owned interaction objects. */
function visiblePendingKind(kind: string | undefined): SessionPendingInteractionStatus | undefined {
  switch (kind) {
    case 'approval':
    case 'plan-review':
    case 'question':
      return kind
    default:
      return undefined
  }
}

function runningChildCount(list: SessionListState, parentId: SessionId, statuses: SessionStatuses): number {
  return list.projectionsBySession[parentId]?.values.subagentCatalog?.reduce(
    (count, child) => count + ((statuses.get(child.id)?.running ?? list.byId[child.id]?.running) === true ? 1 : 0),
    0,
  ) ?? 0
}

function sessionNode(
  s: SessionSummary,
  list: SessionListState,
  statuses: SessionStatuses,
  pinned: ReadonlySet<SessionId>,
  archived: ReadonlySet<SessionId>,
  temporary: ReadonlySet<SessionId>,
): SessionNode {
  const status = statuses.get(s.id)
  const pendingInteraction = visiblePendingKind(status?.pendingInteraction?.kind)
  // Rows show the checkout the Session works in; grouping stays with the header's original project.
  const root = selectSessionDirectory(list, s.id)
  return {
    id: s.id,
    title: sessionTitle(s),
    blank: s.blank,
    running: status?.running ?? s.running,
    runningSubagentCount: runningChildCount(list, s.id, statuses),
    completed: status?.completionUnread === true,
    failed: status?.completionFailed === true,
    pinned: !archived.has(s.id) && pinned.has(s.id),
    archived: archived.has(s.id),
    temporary: temporary.has(s.id),
    updatedAt: s.updatedAt,
    ...(root === undefined || root === '' ? {} : { cwd: root }),
    ...(pendingInteraction === undefined ? {} : { pendingInteraction }),
  }
}

/**
 * Derive the workspace browser groups with every session as a top-level row.
 *
 * Every group shows, except that the archived-only filter drops groups
 * without visible members; sessions populate under expanded groups with
 * pinned rows leading in the selected local order. Blank sessions are
 * excluded except for the selected provisional New Session row; archived
 * sessions keep their slots and appear per the archived filter. Content
 * search lives outside this derivation (see {@link deriveSearchResults}).
 * @param list - sessions list snapshot (`mainView` retention feeds containsCurrent).
 * @param workspaces - real Workspaces in Host group order with caller-projected Session order.
 * @param rowState - registry-global pin and archive sets plus the archived filter.
 * @param statuses - unified UI status by Session.
 * @param view - local expansion arrays.
 * @returns group sections in render order.
 */
export function deriveGroups(
  list: SessionListState,
  workspaces: readonly WorkspaceView[],
  rowState: SessionRowState,
  statuses: SessionStatuses,
  view: TreeView,
): GroupNode[] {
  const archived = new Set(rowState.archivedSessionIds)
  const pinned = new Set(rowState.pinnedSessionIds)
  const temporary = new Set(rowState.temporarySessionIds)
  const expandedGroups = new Set(view.expandedGroups)
  const current = currentRowSessionId(list)
  const currentGroup = current === undefined
    ? undefined
    : owningGroupKey(workspaces, current, rowState.temporarySessionIds)
  const groups: GroupNode[] = []
  for (const g of groupByWorkspace(
    list, workspaces, archived, rowState.archivedFilter, temporary, view.ungroupedOrder,
  )) {
    const expanded = expandedGroups.has(g.key)
    groups.push({
      key: g.key,
      kind: g.kind,
      workspaceId: g.workspaceId,
      cwd: g.cwd,
      createdAt: g.createdAt,
      label: g.label,
      sessionCount: g.sessions.length,
      expanded,
      containsCurrent: g.key === currentGroup,
      sessions: expanded
        ? sectionMembers(g.sessions, pinned, archived)
          .map(session => sessionNode(session, list, statuses, pinned, archived, temporary))
        : [],
    })
  }
  return groups
}

/**
 * Derive the Temporary section's rows in the section's own order.
 *
 * Independent of {@link deriveGroups} in every input the section owns: it
 * applies the archived filter the caller supplies as the section's own and
 * orders by the section's own mode, so neither the Workspace section's filter
 * nor its order mode reaches this bucket. The section always renders, so an
 * empty result is ordinary rather than a reason to omit it.
 *
 * Returns ids rather than rows: the section draws them through the same flat
 * row run as the flat list, which derives each row's presentation itself.
 * @param list - sessions list snapshot.
 * @param memberIds - the section's members, from the registry set over the whole list.
 * @param rowState - registry-global sets plus the SECTION's archived filter.
 * @param orderBy - the section's own order mode.
 * @param stored - the section's saved manual order, read only under `orderBy === 'manual'`.
 * @returns the section's visible members in rendered order.
 */
export function deriveTemporaryMemberIds(
  list: SessionListState,
  memberIds: readonly SessionId[],
  rowState: SessionRowState,
  orderBy: SessionOrderBy,
  stored: readonly string[] | undefined,
): SessionId[] {
  const archived = new Set(rowState.archivedSessionIds)
  const current = currentRowSessionId(list)
  // Summaries may lag the registry set, so a member without one drops out
  // before ordering rather than ordering around an absent row.
  const visibleIds = memberIds.filter((id) => {
    const session = list.byId[id]
    /* v8 ignore next -- account may lead the list pull; the row appears when the summary lands. */
    if (session === undefined) return false
    return sessionVisible(session, current, archived, rowState.archivedFilter)
  })
  return orderBy === 'updated'
    ? orderByRecency(visibleIds, list.byId)
    : reconcileManualOrder(visibleIds, stored, list.byId, rowState)
}

/**
 * Select complete flat-list membership, independently of archive visibility.
 * @param list - sessions list snapshot.
 * @returns known ordinary Session ids, including archives and only the current blank.
 */
export function sessionMemberIds(list: SessionListState): SessionId[] {
  return visibleSessionIds(list, [], 'show')
}

/**
 * Select visible flat-list members without deriving row presentation or ordering.
 * @param list - sessions list snapshot.
 * @param archivedSessionIds - registry-global archive set.
 * @param archivedFilter - archived-row visibility choice.
 * @returns known visible Session ids in list order, including ordinary forks and only the current blank.
 */
export function visibleSessionIds(
  list: SessionListState,
  archivedSessionIds: readonly SessionId[],
  archivedFilter: ArchivedFilter,
): SessionId[] {
  const archived = new Set(archivedSessionIds)
  const current = currentRowSessionId(list)
  return list.ids.filter((id) => {
    const s = list.byId[id]
    return s !== undefined && sessionVisible(s, current, archived, archivedFilter)
  })
}

/**
 * Derive flat rows from the browser's complete ordered Session ids, with
 * pinned rows fronted ahead of the supplied order.
 * @param list - sessions list snapshot used to select the ids.
 * @param sessionIds - complete account members in the selected order, including hidden archives.
 * @param rowState - registry-global pin and archive sets plus the archived filter.
 * @param statuses - unified UI status by Session.
 * @returns flat rows in sectioned order with current status indicators.
 */
export function deriveFlat(
  list: SessionListState,
  sessionIds: readonly SessionId[],
  rowState: SessionRowState,
  statuses: SessionStatuses,
): SessionNode[] {
  const archived = new Set(rowState.archivedSessionIds)
  const pinned = new Set(rowState.pinnedSessionIds)
  const temporary = new Set(rowState.temporarySessionIds)
  const current = currentRowSessionId(list)
  const members = sessionIds.flatMap((id) => {
    const session = list.byId[id]
    return session !== undefined && sessionVisible(session, current, archived, rowState.archivedFilter)
      ? [session]
      : []
  })
  return sectionMembers(members, pinned, archived)
    .map(session => sessionNode(session, list, statuses, pinned, archived, temporary))
}

/**
 * Display label of each Session's Workspace: its first Workspace's title, else its cwd
 * label, or the temporary section name for a temporary member.
 */
function workspaceLabels(
  workspaces: readonly WorkspaceView[],
  temporary: ReadonlySet<SessionId>,
  temporaryLabel: string,
): (summary: SessionSummary) => string {
  const workspaceBySession = new Map<SessionId, string>()
  for (const workspace of workspaces) {
    for (const sessionId of workspace.sessionIds) {
      if (!workspaceBySession.has(sessionId)) workspaceBySession.set(sessionId, workspace.title)
    }
  }
  return summary => temporary.has(summary.id)
    ? temporaryLabel
    : workspaceBySession.get(summary.id) ?? workspaceLabel(summary.cwd)
}

/**
 * Search index over the Sessions sidebar search can show, newest first: title
 * and Workspace match fuzzily, the Session id as a substring. Blank placeholders
 * are left out because their canonical title displays localized.
 * @param list - session metadata authority.
 * @param workspaces - Workspace membership and display labels.
 * @param archivedSessionIds - registry-global archive set (members match per the archived filter).
 * @param archivedFilter - archived-row visibility choice; search follows it.
 * @param temporarySessionIds - registry-global temporary set; members label as the temporary group.
 * @param temporaryLabel - localized name of the temporary group, used as a temporary row's Workspace label.
 * @param previous - the index of an earlier list; its prepared titles, labels, and ids are reused.
 * @returns the index {@link deriveSearchResults} searches.
 */
export function sessionSearchIndex(
  list: SessionListState,
  workspaces: readonly WorkspaceView[],
  archivedSessionIds: readonly SessionId[],
  archivedFilter: ArchivedFilter,
  temporarySessionIds: readonly SessionId[],
  temporaryLabel: string,
  previous?: TextSearchIndex<SessionSummary>,
): TextSearchIndex<SessionSummary> {
  const archived = new Set(archivedSessionIds)
  const current = currentRowSessionId(list)
  const labelOf = workspaceLabels(workspaces, new Set(temporarySessionIds), temporaryLabel)
  const visible = list.ids.filter((id) => {
    const summary = list.byId[id]
    return summary !== undefined && !summary.blank && sessionVisible(summary, current, archived, archivedFilter)
  })
  const sessions = orderByRecency(visible, list.byId).map(id => list.byId[id] as SessionSummary)
  const keys = (summary: SessionSummary): SearchKeys => ({ fuzzy: [sessionTitle(summary), labelOf(summary)], substring: [summary.id] })
  return previous === undefined ? new TextSearchIndex(sessions, keys) : previous.update(sessions, keys)
}

/**
 * Merge immediate title/Workspace/Session id fuzzy matches with ranked Host content
 * matches. Local rows lead best match first, newest first among equal matches;
 * content-only rows retain backend order, and duplicate sessions receive the
 * backend snippet in place.
 * @param list - session metadata authority.
 * @param workspaces - Workspace membership and display labels.
 * @param query - caller text; surrounding whitespace is ignored.
 * @param archivedSessionIds - registry-global archive set (members match per the archived filter).
 * @param archivedFilter - archived-row visibility choice; search follows it.
 * @param temporarySessionIds - registry-global temporary set; members label as the temporary group.
 * @param statuses - unified UI status by Session.
 * @param content - ranked Host content-search page.
 * @param limit - protocol-owned maximum merged row count.
 * @param index - {@link sessionSearchIndex} of the same list, Workspaces, temporary set, and archive choice.
 * @param temporaryLabel - localized name of the temporary group, used as a temporary row's Workspace label.
 * @returns bounded deduplicated flat rows and a refine-query hint bit.
 */
export function deriveSearchResults(
  list: SessionListState,
  workspaces: readonly WorkspaceView[],
  query: string,
  archivedSessionIds: readonly SessionId[],
  archivedFilter: ArchivedFilter,
  temporarySessionIds: readonly SessionId[],
  statuses: SessionStatuses,
  content: { items: readonly SessionSearchResultItem[]; hasMore: boolean },
  limit: number,
  index: TextSearchIndex<SessionSummary>,
  temporaryLabel: string,
): SearchResultSet {
  if (query.trim() === '') return { items: [], hasMore: false }
  const archived = new Set(archivedSessionIds)
  const current = currentRowSessionId(list)
  const labelOf = workspaceLabels(workspaces, new Set(temporarySessionIds), temporaryLabel)
  const contentBySession = new Map<SessionId, SessionSearchResultItem>()
  for (const item of content.items) {
    if (!contentBySession.has(item.sessionId)) contentBySession.set(item.sessionId, item)
  }

  const orderedLocal = index.search(query)

  const ordered: SessionSummary[] = []
  const included = new Set<SessionId>()
  const include = (summary: SessionSummary): void => {
    if (included.has(summary.id)) return
    included.add(summary.id)
    ordered.push(summary)
  }
  for (const summary of orderedLocal) include(summary)
  for (const item of content.items) {
    const summary = list.byId[item.sessionId]
    if (summary !== undefined && !summary.blank && sessionVisible(summary, current, archived, archivedFilter)) include(summary)
  }

  return {
    items: ordered.slice(0, limit).map((summary) => {
      const match = contentBySession.get(summary.id)
      const status = statuses.get(summary.id)
      const pendingInteraction = visiblePendingKind(status?.pendingInteraction?.kind)
      return {
        id: summary.id,
        title: sessionTitle(summary),
        workspace: labelOf(summary),
        running: status?.running ?? summary.running,
        runningSubagentCount: runningChildCount(list, summary.id, statuses),
        ...(pendingInteraction === undefined
          ? {}
          : { pendingInteraction }),
        completed: status?.completionUnread === true,
        failed: status?.completionFailed === true,
        archived: archived.has(summary.id),
        ...match === undefined ? {} : { snippet: match.snippet },
      }
    }),
    hasMore: content.hasMore || ordered.length > limit,
  }
}

/** Normalize separators for comparison without interpreting POSIX backslashes as separators. */
function folderPath(path: string): string {
  const windows = /^[A-Za-z]:[/\\]/.test(path) || path.startsWith('\\\\')
  return (windows ? path.replaceAll('\\', '/') : path).replace(/\/+$/, '')
}

/**
 * Find the nearest registered ancestor, excluding the Workspace directory itself.
 * Paths use Host spelling; matching is case-sensitive, like Workspace identity.
 * @param path - Workspace directory.
 * @param parents - registered Workspace directory paths.
 * @returns the owning parent path, or undefined when no parent contains the Workspace.
 */
export function owningParentFolder(path: string, parents: readonly string[]): string | undefined {
  const child = folderPath(path)
  let owner: string | undefined
  let length = -1
  for (const parent of parents) {
    const root = folderPath(parent)
    if (root.length > length && child !== root && child.startsWith(`${root}/`)) {
      owner = parent
      length = root.length
    }
  }
  return owner
}
