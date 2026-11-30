/**
 * The workbench's activity rail: a fixed narrow column of icon-only items, one
 * per view container, that selects what the body draws beside it.
 *
 * The rail owns no state. It draws the containers it is given and reports the
 * selected one back; the workbench offers the files container always and, for a
 * repository, the git view and the history view.
 */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import { IconBranchFillRegular, IconClockOutlineRegular, IconFolderOpenOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from './locales.ts'
import type { WorkbenchContainer } from './store.ts'
import css from './FilesBody.module.css'

/** One view container the rail can select. */
export interface RailItem {
  /** Stable container id. */
  readonly id: WorkbenchContainer
  /** The container's icon; the rail never draws text. */
  readonly icon: ReactNode
  /** Locale key naming the container, used for the tooltip and the accessible name. */
  readonly label: 'rail.files' | 'rail.git' | 'rail.history'
}

/** The file container, always offered: the workbench's own tree and preview. */
export const FILES_RAIL_ITEM: RailItem = { id: 'files', icon: <IconFolderOpenOutlineRegular />, label: 'rail.files' }

/** The git container, offered only when the working directory is a repository. */
export const GIT_RAIL_ITEM: RailItem = { id: 'git', icon: <IconBranchFillRegular />, label: 'rail.git' }

/** The history container, offered with the git container: it needs a repository too. */
export const HISTORY_RAIL_ITEM: RailItem = { id: 'history', icon: <IconClockOutlineRegular />, label: 'rail.history' }

/** The rail's props: the selected container and the gesture that selects one. */
export interface WorkbenchRailProps {
  /** The containers this workbench offers, in rail order. */
  readonly items: readonly RailItem[]
  /** Id of the container the body is drawing. */
  readonly selected: WorkbenchContainer
  /** Select a container. */
  readonly onSelect: (id: WorkbenchContainer) => void
  readonly t: TranslateNS<'sidebarFiles'>
}

/**
 * Render the activity rail.
 * @param props - the selected container, the select gesture, and translate.
 * @returns the rail column.
 */
export function WorkbenchRail({ items, selected, onSelect, t }: WorkbenchRailProps): ReactNode {
  return (
    <div className={css.rail} role="toolbar" aria-orientation="vertical" aria-label={t('rail.aria')} data-files-rail>
      {items.map(item => (
        <Tooltip key={item.id} label={t(item.label)} side="right" delayMs={300}>
          <button
            type="button"
            className={clsx(css.railItem, item.id === selected && css.railItemActive)}
            aria-label={t(item.label)}
            aria-current={item.id === selected ? 'page' : undefined}
            data-files-rail-item={item.id}
            onClick={() => { onSelect(item.id) }}
          >
            {item.icon}
          </button>
        </Tooltip>
      ))}
    </div>
  )
}
