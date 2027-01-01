// 统一使用 20×20 轮廓图标，菜单与底栏共用。
const paths = {
  diagram:'M2 8h4v4H2z M14 3h4v4h-4z M14 13h4v4h-4z M6 10h4 M14 5h-4v10h4',
  overview:'M3 7V4a1 1 0 0 1 1-1h3m6 0h3a1 1 0 0 1 1 1v3m0 6v3a1 1 0 0 1-1 1h-3M7 17H4a1 1 0 0 1-1-1v-3M7 8h6v4H7Z',
  sidebar:'M4 3h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM12 3v14',
  select: 'M3.1 3.9a1 1 0 0 1 1.3-1.2L17 7.2a.9.9 0 0 1 .1 1.7l-5.5 2.2a1 1 0 0 0-.6.6L8.8 17a.9.9 0 0 1-1.7-.1Z',
  bookmark: 'M5 2.5h10a1 1 0 0 1 1 1v14l-6-4-6 4v-14a1 1 0 0 1 1-1Z M8 7h4',
  hand: 'M5.8 11.1V5a1.35 1.35 0 0 1 2.7 0v4.1-6a1.35 1.35 0 0 1 2.7 0V9 4a1.35 1.35 0 0 1 2.7 0v5.5-3.3a1.35 1.35 0 0 1 2.7 0v5.6c0 4-2.3 6.1-5.9 6.1-2.2 0-3.8-.6-5.2-2.6l-2.9-4.2a1.5 1.5 0 0 1 2.3-1.9l.9 1Z',
  free: 'M3 6.3V3.8h14v2.5M10 4v12.2m-3.2 0h6.4',
  text: 'M5 3h10M3 5v10M17 5v10M5 17h10 M2 2h3v3H2z M15 2h3v3h-3z M2 15h3v3H2z M15 15h3v3h-3z M7 7h6m-3 0v6',
  line: 'M2.2 14.8C4.5 4.3 12.6 3.1 17.4 10m-5.3-.5 5.4.7.2-5.3',
  straight: 'M3 16 17 4',
  horizontal: 'M2 10h16',
  dashed: 'M2 10h3m3.5 0h3m3.5 0h3',
  ellipse: 'M17.7 10a7.7 7.7 0 1 1-15.4 0 7.7 7.7 0 1 1 15.4 0Z',
  rect: 'M5 2.9h10a2.1 2.1 0 0 1 2.1 2.1v10a2.1 2.1 0 0 1-2.1 2.1H5A2.1 2.1 0 0 1 2.9 15V5A2.1 2.1 0 0 1 5 2.9Z',
  icon: 'M10 2.2 14 9H6Z M2.6 12h5.3v5.3H2.6z M17.8 14.6a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  ai: 'M8.2 4.3Q9.1 10.4 15 11q-5.9.7-6.8 6.7Q7.5 11.8 1.5 11q6-.8 6.7-6.7Z M15.1 1.8q.3 3.1 3.1 3.3-2.8.3-3.1 3.1-.4-2.8-3.1-3.1 2.8-.3 3.1-3.3Z',
  down: 'm5 8 5 5 5-5',
  next: 'm8 5 5 5-5 5',
  back: 'm12 5-5 5 5 5',
  picture: 'M10 3H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5M3 13l4-4 5 5 2-2 3 3M15 1v6m-3-3h6',
  summary: 'M3 4h14M3 9h10M3 14h6m6-3v6m-3-3h6',
  chat: 'M5.6 15.6 2.8 17l.9-3.6a7 7 0 0 1-1.1-3.9C2.6 5.3 5.8 2.7 10 2.7s7.4 2.6 7.4 6.8-3.2 6.8-7.4 6.8c-1.6 0-3-.2-4.4-.7ZM7 8h6m-6 3h4',
};

export function DockIcon({ name }: { name: keyof typeof paths }) {
  return <svg className={`dock-icon dock-icon-${name}`} viewBox="0 0 20 20" fill="none"
    stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>;
}
