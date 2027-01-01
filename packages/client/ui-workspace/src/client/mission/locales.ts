/** Device navigation and task status copy. */
export const NS = 'workspace.missions'
/** Chinese task and preference labels. */
export const zh = {
  timeline: '查看时间线', title: '任务总览', all: '全部工作空间', attention: '需要你处理', running: '运行中', recent: '最近结束',
  view: '查看全部', close: '返回对话', open: '打开对话', act: '前往处理', lead: '主智能体',
  stop: '停止主任务', stopping: '正在停止', stopError: '未能确认停止结果，请打开对话查看。',
  empty: '暂时没有活动或最近结束的任务', reconnect: '正在恢复连接，显示上次已知状态', loading: '正在同步任务',
  unnamed: '未命名对话', ungrouped: '未分组', expand: '展开任务详情', collapse: '收起任务详情',
  agents: '智能体', finished: '已完成', shared: '共享任务', blocked: '等待前置任务', pending: '待执行',
  minutes: '分钟', now: '刚刚', unread: '未读', idle: '空闲', model: '正在处理任务', read: '正在查看文件',
  write: '正在修改文件', command: '正在运行命令', desktop: '正在操作电脑', tool: '正在使用工具',
  waiting: '等待智能体返回', retry: '正在重试', compact: '正在整理上下文', done: '已完成', failed: '未完成',
  stopped: '已停止', approval: '需要你确认', question: '需要你回复', external: '外部任务',
  mode: '侧栏入口', auto: '自动显示', always: '始终显示', manual: '仅手动打开', threshold: '同时活跃的对话数',
  preview: '在新建对话中显示任务摘要', notify: '后台任务需要处理时显示入口', unsaved: '本次设置仅在当前窗口生效',
  previewTitle: '进行中的任务', fallback: '可从侧栏的“更多”打开任务总览。', live: '活跃对话', unknown: '暂无状态', syncing: '正在同步',
}
/** Locale keys shared across task views. */
export type Key = keyof typeof zh
/** English task and preference labels. */
export const en: Record<Key, string> = {
  timeline: 'View timeline', title: 'Mission control', all: 'All workspaces', attention: 'Needs you', running: 'Running', recent: 'Recently ended',
  view: 'View all', close: 'Back to chat', open: 'Open chat', act: 'Review', lead: 'Lead agent',
  stop: 'Stop lead', stopping: 'Stopping', stopError: 'Could not confirm the stop. Open the chat to check.',
  empty: 'No active or recent tasks', reconnect: 'Reconnecting. Showing the last known status.', loading: 'Syncing tasks',
  unnamed: 'Untitled chat', ungrouped: 'Ungrouped', expand: 'Show task details', collapse: 'Hide task details',
  agents: 'Agents', finished: 'Completed', shared: 'Shared tasks', blocked: 'Waiting on dependencies', pending: 'Pending',
  minutes: 'min', now: 'Just now', unread: 'Unread', idle: 'Idle', model: 'Working', read: 'Reading files',
  write: 'Editing files', command: 'Running a command', desktop: 'Using the computer', tool: 'Using a tool',
  waiting: 'Waiting for agents', retry: 'Retrying', compact: 'Compacting context', done: 'Completed', failed: 'Incomplete',
  stopped: 'Stopped', approval: 'Needs approval', question: 'Needs a reply', external: 'External task',
  mode: 'Sidebar entry', auto: 'Automatic', always: 'Always show', manual: 'Open manually', threshold: 'Concurrent chats',
  preview: 'Show active tasks in new chats', notify: 'Show the entry when a background task needs you',
  unsaved: 'These preferences apply to this window only', previewTitle: 'Active tasks',
  fallback: 'Open Mission control from More in the sidebar.', live: 'Active chats', unknown: 'Status unavailable', syncing: 'Syncing',
}
