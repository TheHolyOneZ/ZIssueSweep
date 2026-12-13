import type { ReactNode } from "react";

export type IconName =
  | "note"
  | "shapes"
  | "inbox"
  | "pulls"
  | "board"
  | "overview"
  | "activity"
  | "repos"
  | "settings"
  | "session"
  | "search"
  | "filter"
  | "sort"
  | "plus"
  | "minus"
  | "clock"
  | "volume"
  | "close"
  | "check"
  | "sweep"
  | "snooze"
  | "reply"
  | "label"
  | "assign"
  | "person"
  | "react"
  | "external"
  | "link"
  | "pin"
  | "mute"
  | "bell"
  | "trash"
  | "merge"
  | "approve"
  | "changes"
  | "comment"
  | "edit"
  | "more"
  | "chevronDown"
  | "chevronUp"
  | "chevronRight"
  | "chevronLeft"
  | "back"
  | "forward"
  | "sidebar"
  | "refresh"
  | "undo"
  | "issueOpen"
  | "issueClosed"
  | "notPlanned"
  | "prOpen"
  | "prMerged"
  | "prClosed"
  | "prDraft"
  | "milestone"
  | "eye"
  | "eyeOff"
  | "lock"
  | "at"
  | "keyboard"
  | "sun"
  | "moon"
  | "winMin"
  | "winMax"
  | "winClose"
  | "copy"
  | "quote"
  | "bold"
  | "italic"
  | "code"
  | "list"
  | "tasks"
  | "heading"
  | "account"
  | "logout"
  | "warning"
  | "info"
  | "branch"
  | "file"
  | "rules"
  | "snippet"
  | "grip"
  | "calendar"
  | "globe"
  | "key"
  | "terminal"
  | "unread"
  | "views"
  | "stale"
  | "checks"
  | "x"
  | "dot"
  | "star"
  | "image";

export const ICON_PATHS: Record<IconName, ReactNode> = {
  image: (
    <>
      <rect x="3" y="3.5" width="14" height="13" rx="1.8" />
      <circle data-p="sun" cx="7.4" cy="7.9" r="1.4" />
      <path data-p="hill" d="m4.4 16.2 6.5-6.1a1.3 1.3 0 0 1 1.8 0L17 14.2" />
    </>
  ),
  star: (
    <path
      data-p="star"
      d="M10 2.8 11.94 7.73 17.23 8.05 13.14 11.42 14.47 16.55 10 13.7 5.53 16.55 6.86 11.42 2.77 8.05 8.06 7.73z"
    />
  ),
  inbox: (
    <>
      <path data-p="tray" d="M3 11.5 5.2 4h9.6l2.2 7.5V16H3z" />
      <path data-p="tray" d="M3 11.5h4l1 2h4l1-2h4" />
      <path data-p="drop" d="M10 1.5v6m-2.4-2.4L10 7.5l2.4-2.4" />
    </>
  ),
  pulls: (
    <>
      <circle data-p="a" cx="5" cy="4.5" r="2" />
      <circle data-p="a" cx="5" cy="15.5" r="2" />
      <path data-p="a" d="M5 6.5v7" />
      <circle data-p="b" cx="15" cy="15.5" r="2" />
      <path data-p="arc" d="M15 13.5V8a2.5 2.5 0 0 0-2.5-2.5H9" />
      <path data-p="head" d="m11 3.5-2 2 2 2" />
    </>
  ),
  board: (
    <>
      <rect data-p="col" x="2.8" y="3" width="4" height="13" rx="1" />
      <rect data-p="col" x="8" y="3" width="4" height="9" rx="1" />
      <rect data-p="col" x="13.2" y="3" width="4" height="11" rx="1" />
    </>
  ),
  overview: (
    <>
      <circle data-p="ring" cx="10" cy="10" r="7.2" />
      <circle data-p="ring" cx="10" cy="10" r="3.6" opacity="0.55" />
      <path data-p="beam" d="M10 10 15.1 4.9" />
      <circle data-p="blip" cx="6.6" cy="12.6" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  activity: <path data-p="line" d="M2 10h3.4l2.2-5.5 3.6 11 2.4-5.5H18" />,
  repos: (
    <>
      <path data-p="l1" d="m10 2.8 7.2 3.6L10 10 2.8 6.4z" />
      <path data-p="l2" d="m2.8 10 7.2 3.6 7.2-3.6" />
      <path data-p="l3" d="m2.8 13.6 7.2 3.6 7.2-3.6" />
    </>
  ),
  settings: (
    <>
      <path d="M3 5.5h14M3 10h14M3 14.5h14" opacity="0.5" />
      <circle data-p="k1" cx="7" cy="5.5" r="1.8" fill="var(--icon-bg, var(--panel))" />
      <circle data-p="k2" cx="13" cy="10" r="1.8" fill="var(--icon-bg, var(--panel))" />
      <circle data-p="k3" cx="9" cy="14.5" r="1.8" fill="var(--icon-bg, var(--panel))" />
    </>
  ),
  session: (
    <>
      <circle data-p="core" cx="10" cy="10" r="2.6" />
      <path data-p="tl" d="M3 6.5V3h3.5" />
      <path data-p="tr" d="M13.5 3H17v3.5" />
      <path data-p="br" d="M17 13.5V17h-3.5" />
      <path data-p="bl" d="M6.5 17H3v-3.5" />
    </>
  ),
  search: (
    <>
      <circle data-p="lens" cx="8.6" cy="8.6" r="5.4" />
      <path data-p="handle" d="m12.6 12.6 4.6 4.6" />
    </>
  ),
  filter: (
    <>
      <path data-p="funnel" d="M2.8 3.5h14.4L11.6 10v5.5l-3.2 1.8V10z" />
    </>
  ),
  sort: (
    <>
      <path data-p="up" d="M6 16V4M3 7l3-3 3 3" />
      <path data-p="down" d="M14 4v12m-3-3 3 3 3-3" />
    </>
  ),
  plus: <path data-p="cross" d="M10 3.5v13M3.5 10h13" />,
  minus: <path d="M3.5 10h13" />,
  volume: (
    <>
      <path data-p="body" d="M3.5 7.6h2.8L10 4.4v11.2l-3.7-3.2H3.5Z" />
      <path data-p="waves" d="M13 7.4a3.6 3.6 0 0 1 0 5.2M15.2 5.4a6.6 6.6 0 0 1 0 9.2" />
    </>
  ),
  clock: (
    <>
      <circle data-p="ring" cx="10" cy="10" r="7" />
      <path data-p="hands" d="M10 6v4.2l2.8 1.8" />
    </>
  ),
  close: <path data-p="cross" d="m4.5 4.5 11 11m0-11-11 11" />,
  x: <path data-p="cross" d="m5.5 5.5 9 9m0-9-9 9" />,
  check: <path data-p="mark" d="m3.8 10.4 4 4 8.4-8.6" />,
  sweep: (
    <>
      <circle data-p="ring" cx="10" cy="10" r="7.4" />
      <path data-p="mark" d="m6.6 10.2 2.4 2.4 4.6-4.8" />
    </>
  ),
  snooze: (
    <>
      <circle data-p="face" cx="10" cy="10.6" r="6.6" />
      <path data-p="hand" d="M10 10.6V6.8" />
      <path data-p="min" d="m10 10.6 2.6 1.6" />
      <path data-p="bell" d="M3.6 3.6 6 1.8m10.4 1.8L14 1.8" />
    </>
  ),
  reply: <path data-p="arrow" d="M8 4 3 9l5 5M3.4 9H11a6 6 0 0 1 6 6v1" />,
  label: (
    <>
      <path data-p="tag" d="M2.8 3h7.4l7 7-7.2 7.2-7.2-7V3z" />
      <circle data-p="hole" cx="6.6" cy="6.8" r="1.2" />
    </>
  ),
  assign: (
    <>
      <circle data-p="head" cx="8" cy="6.4" r="3.2" />
      <path data-p="body" d="M2.4 17c.6-3.4 2.8-5.2 5.6-5.2s5 1.8 5.6 5.2" />
      <path data-p="plus" d="M15.6 5.4v5M13.1 7.9h5" />
    </>
  ),
  person: (
    <>
      <circle data-p="head" cx="10" cy="6.4" r="3.4" />
      <path data-p="body" d="M3.6 17.2c.7-3.6 3.2-5.6 6.4-5.6s5.7 2 6.4 5.6" />
    </>
  ),
  react: (
    <>
      <circle data-p="face" cx="10" cy="10" r="7.2" />
      <circle data-p="eyeL" cx="7.4" cy="8.4" r="0.95" fill="currentColor" stroke="none" />
      <circle data-p="eyeR" cx="12.6" cy="8.4" r="0.95" fill="currentColor" stroke="none" />
      <path data-p="smile" d="M6.8 12a3.8 3.8 0 0 0 6.4 0" />
    </>
  ),
  external: (
    <>
      <path data-p="box" d="M14.6 11.6V16.4H3.6V5.4h4.8" />
      <g data-p="arrow">
        <path d="M11.4 3h5.6v5.6M17 3l-7.4 7.4" />
      </g>
    </>
  ),
  link: (
    <>
      <path data-p="left" d="M8.6 11.4 7 13a3 3 0 0 1-4.2-4.2l2.6-2.6a3 3 0 0 1 4.2 0" />
      <path data-p="right" d="m11.4 8.6 1.6-1.6a3 3 0 0 1 4.2 4.2l-2.6 2.6a3 3 0 0 1-4.2 0" />
      <path data-p="mid" d="m7.8 12.2 4.4-4.4" />
    </>
  ),
  pin: (
    <g data-p="pin">
      <path d="M7 2.8h6l-1 5.2 3 3H5l3-3z" />
      <path d="M10 11v6.2" />
    </g>
  ),
  mute: (
    <>
      <path data-p="spk" d="M3 7.6h3l4-3.6v12L6 12.4H3z" />
      <path data-p="x" d="m13 7.6 4.4 4.8m0-4.8L13 12.4" />
    </>
  ),
  bell: (
    <g data-p="bell">
      <path d="M5 13.6V9a5 5 0 0 1 10 0v4.6l1.6 1.6H3.4z" />
      <path data-p="clap" d="M8.4 17.6a1.8 1.8 0 0 0 3.2 0" />
    </g>
  ),
  trash: (
    <>
      <g data-p="lid">
        <path d="M2.8 5h14.4M7.8 5V3h4.4v2" />
      </g>
      <path data-p="can" d="m4.6 5 .9 12h9l.9-12M8.2 8.4v5.2m3.6-5.2v5.2" />
    </>
  ),
  merge: (
    <>
      <circle cx="5" cy="4.5" r="2" />
      <circle cx="5" cy="15.5" r="2" />
      <circle data-p="tip" cx="15" cy="11" r="2" />
      <path d="M5 6.5v7" />
      <path data-p="arc" d="M5 6.5c0 3 2.6 4.5 5.6 4.5H13" />
    </>
  ),
  approve: (
    <>
      <path
        data-p="badge"
        d="m10 2.4 2 1.6 2.6-.2.6 2.5 2.2 1.4-1 2.3 1 2.3-2.2 1.4-.6 2.5-2.6-.2-2 1.6-2-1.6-2.6.2-.6-2.5-2.2-1.4 1-2.3-1-2.3 2.2-1.4.6-2.5 2.6.2z"
      />
      <path data-p="mark" d="m7 10.2 2.2 2.2 4-4.2" />
    </>
  ),
  changes: (
    <g data-p="flip">
      <path d="M10 2.8v7M6.5 6.3h7M6.5 15.6h7" />
    </g>
  ),
  comment: (
    <>
      <path data-p="bubble" d="M3 4h14v9.4H9.4L5.2 16.8v-3.4H3z" />
      <circle data-p="dot" cx="7" cy="8.7" r="0.85" fill="currentColor" stroke="none" />
      <circle data-p="dot" cx="10" cy="8.7" r="0.85" fill="currentColor" stroke="none" />
      <circle data-p="dot" cx="13" cy="8.7" r="0.85" fill="currentColor" stroke="none" />
    </>
  ),
  edit: (
    <>
      <path data-p="pen" d="m12.8 3.6 3.6 3.6-8.8 8.8H4v-3.6zM11 5.4l3.6 3.6" />
      <path data-p="line" d="M10.6 17h6.6" opacity="0.6" />
    </>
  ),
  more: (
    <>
      <circle data-p="d" cx="4.5" cy="10" r="1.2" fill="currentColor" stroke="none" />
      <circle data-p="d" cx="10" cy="10" r="1.2" fill="currentColor" stroke="none" />
      <circle data-p="d" cx="15.5" cy="10" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  chevronDown: <path data-p="v" d="m5 7.6 5 5 5-5" />,
  chevronUp: <path data-p="v" d="m5 12.4 5-5 5 5" />,
  chevronRight: <path data-p="v" d="m7.6 5 5 5-5 5" />,
  chevronLeft: <path data-p="v" d="m12.4 5-5 5 5 5" />,
  back: <path data-p="arrow" d="M16.4 10H3.8m4.6-4.6L3.8 10l4.6 4.6" />,
  forward: <path data-p="arrow" d="M3.6 10h12.6m-4.6-4.6 4.6 4.6-4.6 4.6" />,
  sidebar: (
    <>
      <rect x="2.8" y="3.6" width="14.4" height="12.8" rx="1.6" />
      <path data-p="bar" d="M7.6 3.6v12.8" />
    </>
  ),
  refresh: (
    <g data-p="spin">
      <path d="M16.2 8.2A6.6 6.6 0 0 0 4.4 6.4M3.8 11.8a6.6 6.6 0 0 0 11.8 1.8" />
      <path d="M4 2.8v3.8h3.8M16 17.2v-3.8h-3.8" />
    </g>
  ),
  undo: (
    <g data-p="spin">
      <path d="M4.4 7.4h8.2a4.6 4.6 0 0 1 0 9.2H8" />
      <path d="M7.4 4.2 4.2 7.4l3.2 3.2" />
    </g>
  ),
  issueOpen: (
    <>
      <circle data-p="ring" cx="10" cy="10" r="7.2" />
      <circle data-p="dot" cx="10" cy="10" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  issueClosed: (
    <>
      <circle data-p="ring" cx="10" cy="10" r="7.2" />
      <path data-p="mark" d="m6.8 10.2 2.2 2.2 4.2-4.4" />
    </>
  ),
  notPlanned: (
    <>
      <circle data-p="ring" cx="10" cy="10" r="7.2" />
      <path data-p="slash" d="m5 15 10-10" />
    </>
  ),
  prOpen: (
    <>
      <circle cx="5" cy="4.5" r="2" />
      <circle cx="5" cy="15.5" r="2" />
      <circle cx="15" cy="15.5" r="2" />
      <path d="M5 6.5v7M15 13.5V8a2.5 2.5 0 0 0-2.5-2.5H9m2-2-2 2 2 2" />
    </>
  ),
  prMerged: (
    <>
      <circle cx="5" cy="4.5" r="2" />
      <circle cx="5" cy="15.5" r="2" />
      <circle cx="15" cy="11" r="2" />
      <path d="M5 6.5v7M5 6.5c0 3 2.6 4.5 5.6 4.5H13" />
    </>
  ),
  prClosed: (
    <>
      <circle cx="5" cy="4.5" r="2" />
      <circle cx="5" cy="15.5" r="2" />
      <circle cx="15" cy="15.5" r="2" />
      <path d="M5 6.5v7M15 13.5V10m-2-6.6 4 4m0-4-4 4" />
    </>
  ),
  prDraft: (
    <>
      <circle cx="5" cy="4.5" r="2" />
      <circle cx="5" cy="15.5" r="2" />
      <circle cx="15" cy="15.5" r="2" />
      <path d="M5 6.5v7M15 4v.6M15 8v.6M15 11.4v.6" />
    </>
  ),
  note: (
    <>
      <path d="M4.2 2.8h8.4l3.2 3.2v11.2H4.2z" />
      <path data-p="fold" d="M12.6 2.8V6h3.2" />
      <path data-p="lines" d="M7 9.6h5.8M7 12.6h4" />
    </>
  ),
  shapes: (
    <>
      <circle data-p="c" cx="6" cy="6" r="3.4" />
      <rect data-p="s" x="11.2" y="2.6" width="6.4" height="6.4" rx="1" />
      <path data-p="t" d="M10 11.4l4.2 6.4H5.8z" />
    </>
  ),
  milestone: (
    <>
      <path d="M5 17.4V2.6" />
      <path data-p="flag" d="M5 3.4h9.6l-2 3.2 2 3.2H5" />
    </>
  ),
  eye: (
    <>
      <path d="M1.8 10S4.8 4.4 10 4.4s8.2 5.6 8.2 5.6-3 5.6-8.2 5.6S1.8 10 1.8 10z" />
      <circle data-p="pupil" cx="10" cy="10" r="2.4" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M1.8 10S4.8 4.4 10 4.4s8.2 5.6 8.2 5.6-3 5.6-8.2 5.6S1.8 10 1.8 10z" opacity="0.6" />
      <path data-p="slash" d="m3.6 16.4 12.8-12.8" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="9" width="12" height="8.4" rx="1.4" />
      <path data-p="shackle" d="M6.8 9V6.4a3.2 3.2 0 0 1 6.4 0V9" />
    </>
  ),
  at: (
    <>
      <circle cx="10" cy="10" r="3" />
      <path data-p="tail" d="M13 7v4.2a2.2 2.2 0 0 0 4.4 0V10a7.4 7.4 0 1 0-3 6" />
    </>
  ),
  keyboard: (
    <>
      <rect x="2.2" y="5" width="15.6" height="10" rx="1.6" />
      <path data-p="keys" d="M5.4 8.2h.2m2.8 0h.2m2.8 0h.2m2.8 0h.2M6 11.8h8" />
    </>
  ),
  sun: (
    <g data-p="spin">
      <circle cx="10" cy="10" r="3.4" />
      <path d="M10 1.8v2m0 12.4v2M1.8 10h2m12.4 0h2M4.2 4.2l1.4 1.4m8.8 8.8 1.4 1.4m0-11.6-1.4 1.4m-8.8 8.8-1.4 1.4" />
    </g>
  ),
  moon: <path data-p="moon" d="M16.4 12.4A7 7 0 0 1 7.6 3.6a7 7 0 1 0 8.8 8.8z" />,
  winMin: <path d="M5 10h10" />,
  winMax: <rect x="5" y="5" width="10" height="10" rx="1" />,
  winClose: <path d="m5.5 5.5 9 9m0-9-9 9" />,
  copy: (
    <>
      <rect data-p="front" x="7" y="7" width="10" height="10" rx="1.4" />
      <path
        data-p="back"
        d="M13 7V4.4A1.4 1.4 0 0 0 11.6 3H4.4A1.4 1.4 0 0 0 3 4.4v7.2A1.4 1.4 0 0 0 4.4 13H7"
      />
    </>
  ),
  quote: <path d="M4 6h4v4.4L6.2 14M12 6h4v4.4L14.2 14" />,
  bold: <path d="M5.6 3.6h5.2a3.2 3.2 0 0 1 0 6.4H5.6zm0 6.4h6a3.2 3.2 0 0 1 0 6.4h-6z" />,
  italic: <path d="M12.6 3.6H8.4m3.2 12.8H7.4M11.6 3.6l-3.2 12.8" />,
  code: <path data-p="code" d="M7 5.4 2.6 10 7 14.6m6-9.2 4.4 4.6-4.4 4.6" />,
  list: <path d="M7.4 5h9.8M7.4 10h9.8M7.4 15h9.8M3 5h.6M3 10h.6M3 15h.6" />,
  tasks: (
    <>
      <path d="M9.4 5h7.8M9.4 10h7.8M9.4 15h7.8" />
      <path data-p="mark" d="m2.8 5 1.4 1.4L6.8 3.8" />
      <rect x="2.8" y="12.4" width="4" height="4" rx="0.8" />
    </>
  ),
  heading: <path d="M4.4 3.6v12.8m11.2-12.8v12.8M4.4 10h11.2" />,
  account: (
    <>
      <circle cx="10" cy="10" r="7.6" />
      <circle cx="10" cy="8.2" r="2.6" />
      <path d="M5.2 15.6c1-2.2 2.8-3.2 4.8-3.2s3.8 1 4.8 3.2" />
    </>
  ),
  logout: (
    <>
      <path d="M8 3H4v14h4" />
      <path data-p="arrow" d="M8.6 10H17m-3.4-3.4L17 10l-3.4 3.4" />
    </>
  ),
  warning: (
    <>
      <path d="M10 2.8 18.2 17H1.8z" />
      <path data-p="bang" d="M10 8v4.2m0 2.2v.2" />
    </>
  ),
  info: (
    <>
      <circle cx="10" cy="10" r="7.4" />
      <path d="M10 9v5m0-7.4v.2" />
    </>
  ),
  branch: (
    <>
      <circle cx="5.4" cy="4.6" r="2" />
      <circle cx="5.4" cy="15.4" r="2" />
      <circle cx="14.6" cy="4.6" r="2" />
      <path d="M5.4 6.6v6.8m9.2-6.8c0 4-9.2 3-9.2 6.8" />
    </>
  ),
  file: (
    <>
      <path d="M4.4 2.8h7.2l4 4v10.4H4.4z" />
      <path d="M11.4 2.8v4.2h4.2" />
    </>
  ),
  rules: <path data-p="bolt" d="M11.4 2 4.6 11.2h5l-1 6.8 6.8-9.2h-5z" />,
  snippet: (
    <>
      <path data-p="page" d="M4 2.8h12v14.4l-6-3.4-6 3.4z" />
      <path d="M7 6.6h6M7 9.6h4" />
    </>
  ),
  grip: (
    <>
      <circle cx="7.6" cy="5.2" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12.4" cy="5.2" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="7.6" cy="10" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12.4" cy="10" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="7.6" cy="14.8" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12.4" cy="14.8" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="4.4" width="14" height="12.6" rx="1.4" />
      <path d="M3 8.4h14M7 2.4v3.4m6-3.4v3.4" />
    </>
  ),
  globe: (
    <>
      <circle cx="10" cy="10" r="7.4" />
      <path
        data-p="meridian"
        d="M10 2.6c-2.4 2.4-2.4 12.4 0 14.8m0-14.8c2.4 2.4 2.4 12.4 0 14.8M2.6 10h14.8"
      />
    </>
  ),
  key: (
    <>
      <circle cx="6.6" cy="13.4" r="3.6" />
      <path data-p="shaft" d="m9.2 10.8 7.4-7.4m-2.4 2.4 2 2m-4.2.2 1.6 1.6" />
    </>
  ),
  terminal: (
    <>
      <rect x="2.4" y="3.6" width="15.2" height="12.8" rx="1.6" />
      <path data-p="prompt" d="m5.6 8 2.4 2.2-2.4 2.2M10 12.8h4" />
    </>
  ),
  unread: <circle data-p="blip" cx="10" cy="10" r="3.4" fill="currentColor" stroke="none" />,
  dot: <circle cx="10" cy="10" r="2.4" fill="currentColor" stroke="none" />,
  views: (
    <>
      <path d="M3 4.4h14M3 10h9M3 15.6h6" />
      <circle data-p="lens" cx="15" cy="14" r="2.4" />
    </>
  ),
  stale: (
    <>
      <path d="M10 2.8a7.2 7.2 0 1 0 7.2 7.2" />
      <path data-p="hand" d="M10 6v4l2.4 2.4" />
      <path d="M14.6 2.6h3v3" opacity="0.6" />
    </>
  ),
  checks: (
    <>
      <circle cx="10" cy="10" r="7.4" />
      <path data-p="mark" d="M6.4 10.4h1.6l1.4-3 1.6 6 1.4-3h1.4" />
    </>
  ),
};
