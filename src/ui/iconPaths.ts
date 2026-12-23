// Original artwork on a 24 × 24 grid. Filled paths use even-odd cutouts.
type Shape = { line?: string; ink?: string; active?: string }
const circle = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`
const photo =
  'M5.5 3.5h13a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3Z'
const paper = 'M3 5.5Q3 3 5.5 3H17v14.5q0 2.3 1.8 3.5H6q-3 0-3-3Z'
const profile =
  'M3.5 19.5c.6-3.9 3.9-6 8.5-6s7.9 2.1 8.5 6q.1 1.5-1.7 1.5H5.2q-1.8 0-1.7-1.5Z'
const heart =
  'M12 21C9.6 19.3 2 14.6 2 8.8 2 5.6 4.3 3.5 7.3 3.5c2.2 0 3.8 1.2 4.7 2.8.9-1.6 2.5-2.8 4.7-2.8 3 0 5.3 2.1 5.3 5.3 0 5.8-7.6 10.5-10 12.2Z'
const play =
  'M5.5 5.6q0-2.8 2.5-1.4l11.2 6.4q2.4 1.4 0 2.8L8 19.8q-2.5 1.4-2.5-1.4Z'
const lens = circle(10.4, 10.4, 7.6) + 'M16 16l5 5'
const drive =
  'M2.5 14 5.3 5.9q.5-1.4 2-1.4h9.4q1.5 0 2 1.4l2.8 8.1M5 12.5h14q2.5 0 2.5 2.5v2q0 2.5-2.5 2.5H5q-2.5 0-2.5-2.5v-2q0-2.5 2.5-2.5Z'
export const shapes = {
  Download: { line: 'M12 3v12m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4' },
  Landscape: {
    line: photo + 'M3 16.5l5.2-5.2q1.3-1.3 2.6 0l4.3 4.3q1 1 2.1 0l3.9-3.9',
    ink: circle(15.8, 8.3, 1.85),
    active:
      photo +
      circle(15.8, 8.3, 2) +
      'M4.3 17.1l4.5-4.5q.7-.7 1.4 0l4 4q1.9 1.9 3.8 0l1.7-1.7v2.6q0 1.2-1.2 1.2h-13q-1.2 0-1.2-1.2Z',
  },
  Journal: {
    line: paper + 'M18.8 21q2.2 0 2.2-3V7.5h-1M6.5 12.5h7M6.5 16.5H11',
    ink: 'M6.5 6.5h7v3h-7Z',
    active:
      paper +
      'M6 6h8v3.5H6ZM6 11.8h8v1.7H6ZM6 15.8h5.5v1.7H6ZM19 7h3v11q0 2-1.5 2t-1.5-2Z',
  },
  MusicNotes: {
    line:
      'M8 17.5V5.3L20 3v12.2M8 9.5l12-2.3' +
      circle(5.5, 17.5, 2.5) +
      circle(17.5, 15.2, 2.5),
    active:
      'M7 4.5 21 2v13.2a3.5 3.5 0 1 1-2-3.16V8.1L9 10v7.5a3.5 3.5 0 1 1-2-3.16Z',
  },
  RecordDisc: {
    line:
      circle(12, 12, 9.5) +
      circle(12, 12, 3.3) +
      'M5.5 11a6.7 6.7 0 0 1 5-5.4m8 7.4a6.7 6.7 0 0 1-5 5.4',
    active:
      circle(12, 12, 10) +
      circle(12, 12, 4) +
      circle(12, 12, 1.3) +
      'M4.1 11A8 8 0 0 1 11 4.1L11 5.7A6.5 6.5 0 0 0 5.7 11ZM19.9 13A8 8 0 0 1 13 19.9V18.3A6.5 6.5 0 0 0 18.3 13Z',
  },
  Profile: {
    line: circle(12, 6.8, 4.3) + profile,
    active: circle(12, 6.8, 4.7) + profile,
  },
  Search: { line: lens },
  ZoomIn: { line: lens + 'M7.4 10.4h6m-3-3v6' },
  ZoomOut: { line: lens + 'M7.4 10.4h6' },
  Maximize: {
    line: 'M3 9V4q0-1 1-1h5m6 0h5q1 0 1 1v5m0 6v5q0 1-1 1h-5m-6 0H4q-1 0-1-1v-5',
  },
  Fit: { line: 'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5' },
  Heart: { line: heart, active: heart },
  Check: { line: 'M3.5 12.5 9.2 18 21 5.8' },
  Filter: {
    line:
      'M2.5 7H6m5.5 0h10m-19 10h10m5.5 0h3.5' +
      circle(8.75, 7, 2.75) +
      circle(15.25, 17, 2.75),
  },
  ChevronLeft: { line: 'M15.5 4.5 8 12l7.5 7.5' },
  ChevronRight: { line: 'M8.5 4.5 16 12l-7.5 7.5' },
  ChevronDown: { line: 'M4.5 8.5 12 16l7.5-7.5' },
  Close: { line: 'M5 5l14 14M19 5 5 19' },
  ArrowRight: { line: 'M3 12h17.5M14 5.5l6.5 6.5-6.5 6.5' },
  Open: { line: 'M5 19 19 5M7.5 5H19v11.5' },
  HistoryArrow: { line: 'M19 19 5 5m11.5 0H5v11.5' },
  OpenCircle: { line: circle(12, 12, 9.6) + 'M8.5 15.5l7-7M8 8.5h7.5V16' },
  Queue: {
    line: 'M3 5h18M3 11.5h8M3 18h8',
    ink: 'M15 10.4q0-1.3 1.1-.6l6 4.2q.9.7 0 1.4l-6 4.2q-1.1.7-1.1-.6Z',
  },
  List: {
    line: 'M8 5h13M8 12h13M8 19h13',
    ink: circle(3, 5, 1.3) + circle(3, 12, 1.3) + circle(3, 19, 1.3),
  },
  Play: { line: play, active: play },
  PlayCircle: { ink: circle(12, 12, 10) + 'M9.5 7.3l7.6 4.7-7.6 4.7Z' },
  Pause: {
    ink: 'M5 5q0-1 1-1h3q1 0 1 1v14q0 1-1 1H6q-1 0-1-1ZM14 5q0-1 1-1h3q1 0 1 1v14q0 1-1 1h-3q-1 0-1-1Z',
  },
  SkipBack: {
    ink: 'M4 4h2.6v16H4ZM20 5q0-1.8-1.7-.8L8 11q-1.4 1 0 2l10.3 6.8q1.7 1 1.7-.8Z',
  },
  SkipForward: {
    ink: 'M20 4h-2.6v16H20ZM4 5q0-1.8 1.7-.8L16 11q1.4 1 0 2L5.7 19.8Q4 20.8 4 19Z',
  },
  Repeat: {
    line: 'M3 12V9q0-4 4-4h11m-3-3 3 3-3 3m6 4v3q0 4-4 4H6m3-3-3 3 3 3',
  },
  Wave: { line: 'M3 9v6M7.5 5v14M12 8v8M16.5 3v18M21 9v6' },
  Storage: {
    line: 'M3.5 6.5a8.5 3.5 0 1 0 17 0a8.5 3.5 0 1 0-17 0V17.5a8.5 3.5 0 0 0 17 0v-11M3.5 12a8.5 3.5 0 0 0 17 0',
  },
  Feedback: {
    line: 'M7 18H6q-3.5 0-3.5-3.5V7q0-3.5 3.5-3.5h12q3.5 0 3.5 3.5v7.5Q21.5 18 18 18h-6l-5 3.5Z',
    ink: circle(8, 10.8, 1.1) + circle(12, 10.8, 1.1) + circle(16, 10.8, 1.1),
  },
  Privacy: {
    line: 'M12 2 3.8 5.2v5.2c0 6 3.4 9 8.2 11.6 4.8-2.6 8.2-5.6 8.2-11.6V5.2ZM8.5 11.5l2.5 2.6 4.8-5',
  },
  Trash: {
    line: 'M3 6h18M8 6l1-3h6l1 3M5.5 6l1 13q.2 2 2 2h7q1.8 0 2-2l1-13M10 10v7m4-7v7',
  },
  Clock: { line: circle(12, 12, 9.5) + 'M12 6v6l4 2.5' },
  Retry: { line: 'M20 9a8.5 8.5 0 1 0 .2 5M20 3v6h-6' },
  Offline: {
    line: 'M3 3l18 18M2 8a16 16 0 0 1 3.5-2.2M10 4.6A16 16 0 0 1 22 8M5.5 12a10 10 0 0 1 4-2m6 0a10 10 0 0 1 3 2M9 16q3-2 6 0',
    ink: circle(12, 19.5, 1.5),
  },
  StorageWarning: { line: drive + 'M12 7v2.4', ink: circle(12, 16, 1.2) },
} satisfies Record<string, Shape>
export type IconName = keyof typeof shapes
export function paths(name: IconName, active = false): Shape {
  const shape: Shape = shapes[name]
  return active && shape.active ? { ink: shape.active } : shape
}
