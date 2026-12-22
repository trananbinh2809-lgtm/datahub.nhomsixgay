import { useEffect, useState, type ComponentType } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CheckSquare,
  FolderGit2,
  FolderKanban,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Bell,
  MessageSquare,
  Moon,
  ScrollText,
  Search,
  Sun,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { apiRequest, logoutSession, refreshSession, setAuthToken } from './api/client.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { Avatar } from './components/Avatar.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { HierarchyView } from './components/HierarchyView.tsx';
import { MembersView } from './components/MembersView.tsx';
import { Modal } from './components/Modal.tsx';
import { AdminView } from './components/AdminView.tsx';
import { MessagesView } from './components/MessagesView.tsx';
import { ScoresView } from './components/ScoresView.tsx';
import { ProjectsView } from './components/ProjectsView.tsx';
import { RepositoryView } from './components/RepositoryView.tsx';
import { TasksView } from './components/TasksView.tsx';
import { UploadView } from './components/UploadView.tsx';
import { VersionHistoryView } from './components/VersionHistoryView.tsx';
import type { PageView, User, UserRole } from './types.ts';
import { getRoleLabel } from './utils/hubLogic.ts';
import { connectRealtime, disconnectRealtime, DATA_CHANGED_EVENT, NOTIFICATION_NEW_EVENT } from './utils/realtime.ts';

interface NavItem {
  id: PageView;
  label: string;
  icon: ComponentType<{ className?: string }>;
  roles: UserRole[];
  section: string;
}

// Menu theo đúng ba chế độ: admin chỉ quản trị phân cấp, không nhiệm vụ/dự án/tài liệu;
// giảng viên lớp học phần, tiến độ, tin nhắn, giao bài tập; sinh viên nhóm, nhiệm vụ, tài liệu, điểm.
const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard, roles: ['admin'], section: 'Quản trị' },
  { id: 'hierarchy', label: 'Khoa, khóa & tài khoản', icon: Building2, roles: ['admin'], section: 'Quản trị' },
  { id: 'admin', label: 'Nhật ký quản trị', icon: ScrollText, roles: ['admin'], section: 'Quản trị' },
  { id: 'hierarchy', label: 'Lớp học phần', icon: BookOpen, roles: ['lecturer'], section: 'Lớp & điểm' },
  { id: 'dashboard', label: 'Tiến độ', icon: BarChart3, roles: ['lecturer'], section: 'Lớp & điểm' },
  { id: 'scores', label: 'Bảng điểm', icon: Award, roles: ['lecturer'], section: 'Lớp & điểm' },
  { id: 'tasks', label: 'Nhiệm vụ', icon: CheckSquare, roles: ['lecturer'], section: 'Dự án & nhiệm vụ' },
  { id: 'repository', label: 'Tài liệu', icon: HardDrive, roles: ['lecturer'], section: 'Tài liệu' },
  { id: 'messages', label: 'Tin nhắn', icon: MessageSquare, roles: ['lecturer'], section: 'Liên lạc' },
  { id: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard, roles: ['leader', 'member'], section: 'Tổng quan' },
  { id: 'projects', label: 'Dự án nhóm', icon: FolderKanban, roles: ['leader', 'member'], section: 'Dự án & nhiệm vụ' },
  { id: 'tasks', label: 'Nhiệm vụ', icon: CheckSquare, roles: ['leader', 'member'], section: 'Dự án & nhiệm vụ' },
  { id: 'hierarchy', label: 'Lớp & nhóm', icon: BookOpen, roles: ['leader', 'member'], section: 'Lớp & điểm' },
  { id: 'scores', label: 'Bảng điểm', icon: Award, roles: ['leader'], section: 'Lớp & điểm' },
  { id: 'scores', label: 'Điểm của mình', icon: Award, roles: ['member'], section: 'Lớp & điểm' },
  { id: 'repository', label: 'Tài liệu', icon: HardDrive, roles: ['leader', 'member'], section: 'Tài liệu' },
  { id: 'messages', label: 'Tin nhắn', icon: MessageSquare, roles: ['leader', 'member'], section: 'Liên lạc' },
];

const VALID_VIEWS: PageView[] = [
  'dashboard', 'projects', 'tasks', 'upload', 'repository',
  'versions', 'members', 'scores', 'admin', 'hierarchy', 'messages',
];

function readViewFromUrl(): PageView | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('view') as PageView | null;
    return raw && VALID_VIEWS.includes(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeViewToUrl(nextView: PageView, replace = false): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('view', nextView);
    if (replace) window.history.replaceState({ view: nextView }, '', url.toString());
    else window.history.pushState({ view: nextView }, '', url.toString());
  } catch { /* ignore history error */ }
}

function defaultViewForRole(role: UserRole): PageView {
  if (role === 'lecturer') return 'hierarchy';
  return 'dashboard';
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [view, setView] = useState<PageView>(() => readViewFromUrl() || 'dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try { return window.localStorage.getItem('datahub-dark') === '1'; } catch { return false; }
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ type: string; id: number; title: string; subtitle: string; view: PageView }>>([]);
  const [showSearch, setShowSearch] = useState(false);
  const [notifications, setNotifications] = useState<Array<{ id: number; title: string; body: string; link_view: string; is_read: number; created_at: string }>>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('datahub-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try { window.localStorage.setItem('datahub-dark', darkMode ? '1' : '0'); } catch { /* bỏ qua */ }
  }, [darkMode]);

  useEffect(() => {
    if (!user) return;
    connectRealtime();
    let cancelled = false;
    const load = () => {
      apiRequest<{ notifications: typeof notifications; unreadCount: number }>('/api/notifications')
        .then((res) => { if (!cancelled) { setNotifications(res.notifications); setUnreadCount(res.unreadCount); } })
        .catch(() => { /* chuông thông báo lỗi thì bỏ qua */ });
    };
    load();
    // Thông báo và dữ liệu mới đến qua Socket.IO thì cập nhật ngay,
    // không chờ vòng hỏi lại 30 giây như trước.
    window.addEventListener(NOTIFICATION_NEW_EVENT, load);
    window.addEventListener(DATA_CHANGED_EVENT, load);
    const timer = window.setInterval(load, 60000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener(NOTIFICATION_NEW_EVENT, load);
      window.removeEventListener(DATA_CHANGED_EVENT, load);
    };
  }, [user]);

  useEffect(() => {
    if (searchQuery.trim().length < 2) { setSearchResults([]); return; }
    const timer = window.setTimeout(() => {
      apiRequest<{ results: typeof searchResults }>(`/api/search?q=${encodeURIComponent(searchQuery.trim())}`)
        .then((res) => { setSearchResults(res.results); setShowSearch(true); })
        .catch(() => setSearchResults([]));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    try {
      window.localStorage.setItem('datahub-sidebar-collapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      // Không lưu được trạng thái panel thì bỏ qua, giao diện vẫn dùng bình thường.
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onPopState = () => {
      const fromUrl = readViewFromUrl();
      if (fromUrl) setView(fromUrl);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileMenuOpen]);

  // Tải lại trang: thử refresh cookie để giữ phiên, không dùng localStorage.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (await refreshSession()) {
        try {
          const res = await apiRequest<{ user: User }>('/api/auth/me');
          if (!cancelled) {
            setUser(res.user);
            const urlView = readViewFromUrl();
            const target = urlView || defaultViewForRole(res.user.role);
            setView(target);
            writeViewToUrl(target, true);
          }
        } catch {
          // Phiên không còn hợp lệ: ở lại màn hình đăng nhập.
        }
      }
      if (!cancelled) setRestoring(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  // Cross-view contextual selections
  const [tasksFilterProjectId, setTasksFilterProjectId] = useState<number | null>(null);
  const [uploadPreset, setUploadPreset] = useState<{
    projectId: number | null;
    taskId: number | null;
    assetId: number | null;
  }>({ projectId: null, taskId: null, assetId: null });
  const [versionAssetId, setVersionAssetId] = useState<number | null>(null);
  const [joinPreview, setJoinPreview] = useState<{
    code: string;
    kind: 'class' | 'group';
    className: string;
    courseName: string;
    lecturerName: string;
    canJoin: boolean;
    alreadyJoined: boolean;
  } | null>(null);
  const [joinError, setJoinError] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [nextPw, setNextPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwOk, setPwOk] = useState('');

  // Mở link QR vào lớp/nhóm: sau đăng nhập hiện popup xác nhận tham gia.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const inspectJoinUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const groupCode = params.get('joinGroup');
      const code = groupCode || params.get('joinClass');
      if (!code) return;
      const req = groupCode
        ? apiRequest<{
            group: { name: string; className: string; leaderName: string };
            canJoin: boolean;
            alreadyJoined?: boolean;
          }>(`/api/groups/join/${encodeURIComponent(code)}`).then((res) => ({
            name: res.group.name,
            sub: res.group.className,
            who: res.group.leaderName ? `Trưởng nhóm: ${res.group.leaderName}` : '',
            canJoin: res.canJoin,
            alreadyJoined: Boolean(res.alreadyJoined),
          }))
        : apiRequest<{
            class: { name: string; courseName: string; lecturerName: string };
            canJoin: boolean;
            alreadyJoined?: boolean;
          }>(`/api/classes/join/${encodeURIComponent(code)}`).then((res) => ({
            name: res.class.name,
            sub: res.class.courseName,
            who: res.class.lecturerName,
            canJoin: res.canJoin,
            alreadyJoined: Boolean(res.alreadyJoined),
          }));
      req
        .then((res) => {
          if (!cancelled) {
            setJoinError('');
            setJoinPreview({
              code,
              kind: groupCode ? 'group' : 'class',
              className: res.name,
              courseName: res.sub,
              lecturerName: res.who,
              canJoin: res.canJoin,
              alreadyJoined: res.alreadyJoined,
            });
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setJoinPreview(null);
            setJoinError(err instanceof Error ? err.message : 'Mã QR không còn hiệu lực.');
          }
        });
    };
    inspectJoinUrl();
    window.addEventListener('popstate', inspectJoinUrl);
    return () => {
      cancelled = true;
      window.removeEventListener('popstate', inspectJoinUrl);
    };
  }, [user]);

  function closeJoinPopup() {
    setJoinPreview(null);
    setJoinError('');
    const url = new URL(window.location.href);
    url.searchParams.delete('joinClass');
    url.searchParams.delete('joinGroup');
    window.history.replaceState({}, '', url.toString());
  }

  async function confirmJoinClass() {
    if (!joinPreview) return;
    if (joinPreview.alreadyJoined) {
      const target = joinPreview.kind === 'group' ? 'projects' : 'hierarchy';
      closeJoinPopup();
      setView(target);
      writeViewToUrl(target);
      return;
    }
    setJoinBusy(true);
    setJoinError('');
    try {
      await apiRequest(
        joinPreview.kind === 'group'
          ? `/api/groups/join/${encodeURIComponent(joinPreview.code)}`
          : `/api/classes/join/${encodeURIComponent(joinPreview.code)}`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      const target = joinPreview.kind === 'group' ? 'projects' : 'hierarchy';
      closeJoinPopup();
      setView(target);
      writeViewToUrl(target);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Không tham gia lớp được.');
    } finally {
      setJoinBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pwBusy) return;
    setPwError('');
    setPwOk('');
    if (!curPw) {
      setPwError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (nextPw.length < 8) {
      setPwError('Mật khẩu mới phải có ít nhất 8 ký tự.');
      return;
    }
    if (nextPw !== confirmPw) {
      setPwError('Mật khẩu mới và mật khẩu xác nhận không khớp.');
      return;
    }
    setPwBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPw, newPassword: nextPw }),
      });
      if (res.token) setAuthToken(res.token);
      setCurPw('');
      setNextPw('');
      setConfirmPw('');
      setPwOk('Đã đổi mật khẩu thành công.');
      window.setTimeout(() => {
        setShowChangePw(false);
        setPwOk('');
      }, 900);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Không đổi được mật khẩu.');
    } finally {
      setPwBusy(false);
    }
  }

  if (restoring) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-medium text-slate-700">
          <div className="w-7 h-7 rounded-lg bg-red-600 text-white flex items-center justify-center">
            <FolderGit2 className="w-4 h-4" />
          </div>
          <span>Đang khôi phục phiên DATAHUB...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(authedUser) => {
          setUser(authedUser);
          const next = defaultViewForRole(authedUser.role);
          setView(next);
          writeViewToUrl(next, true);
        }}
      />
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const internalStudentView =
    (view === 'upload' || view === 'versions') &&
    (user.role === 'leader' || user.role === 'member' || user.role === 'lecturer');
  const activeView =
    visibleNav.some((item) => item.id === view) || internalStudentView
      ? view
      : defaultViewForRole(user.role);
  const activeNavLabel =
    visibleNav.find((i) => i.id === activeView)?.label || visibleNav[0]?.label || 'Tổng quan';

  function navigateTo(nextView: PageView) {
    if (nextView !== 'tasks') setTasksFilterProjectId(null);
    if (nextView !== 'upload') setUploadPreset({ projectId: null, taskId: null, assetId: null });
    if (nextView !== 'versions') setVersionAssetId(null);
    setView(nextView);
    writeViewToUrl(nextView);
    setMobileMenuOpen(false);
  }

  function handleLogout() {
    disconnectRealtime();
    void logoutSession();
    setUser(null);
    setView('dashboard');
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('view');
      window.history.replaceState({}, '', url.toString());
    } catch { /* ignore */ }
  }

  const renderSidebar = (collapsed: boolean) => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 overflow-hidden">
      {/* Brand */}
      <div className={`h-16 border-b border-slate-200 flex items-center justify-between ${collapsed ? 'px-3' : 'px-5'}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
            <FolderGit2 className="w-4 h-4" />
          </div>
          {!collapsed && (
            <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              DATAHUB
            </span>
          )}
        </div>
        <button
          type="button"
          aria-label="Đóng menu điều hướng"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav aria-label="Điều hướng chính" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {visibleNav.map((item, idx) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          const showSection = !collapsed && (idx === 0 || visibleNav[idx - 1].section !== item.section);
          return (
            <div key={`${item.id}-${item.label}`}>
            {showSection && (
              <div className="px-3 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{item.section}</div>
            )}
            <button
              type="button"
              title={collapsed ? item.label : undefined}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigateTo(item.id)}
              className={`w-full flex items-center ${collapsed ? 'justify-center px-0' : 'gap-3 px-3'} min-h-11 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600/30 ${
                isActive
                  ? 'bg-red-50 text-red-700 font-semibold border border-red-200/80'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
              }`}
            >
              <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-red-600' : 'text-slate-500'}`} />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
            </div>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className={`border-t border-slate-200 space-y-3 ${collapsed ? 'p-3' : 'p-4'}`}>
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`} title={collapsed ? `${user.fullName} · ${getRoleLabel(user.role)}` : undefined}>
          <Avatar name={user.fullName} src={user.avatarUrl} size="md" />
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900 truncate">{user.fullName}</div>
              <div className="text-xs text-slate-500 truncate">{getRoleLabel(user.role)}</div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setPwError('');
            setPwOk('');
            setCurPw('');
            setNextPw('');
            setConfirmPw('');
            setShowChangePw(true);
            setMobileMenuOpen(false);
          }}
          title={collapsed ? 'Đổi mật khẩu' : undefined}
          aria-label="Đổi mật khẩu"
          className="w-full inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600/30"
        >
          <KeyRound className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Đổi mật khẩu</span>}
        </button>
        <button
          type="button"
          onClick={handleLogout}
          title={collapsed ? 'Đăng xuất' : undefined}
          aria-label="Đăng xuất"
          className="w-full inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600/30"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Đăng xuất</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar: đóng/mở được, chiều rộng chuyển mượt, nội dung chính không nhảy */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {renderSidebar(sidebarCollapsed)}
      </aside>

      {/* Mobile Sidebar Drawer */}
      <div
        className={`fixed inset-0 z-50 lg:hidden ${mobileMenuOpen ? '' : 'pointer-events-none'}`}
        aria-hidden={!mobileMenuOpen}
      >
        <div
          className={`fixed inset-0 bg-slate-900/40 transition-opacity duration-200 ${
            mobileMenuOpen ? 'opacity-100' : 'opacity-0'
          }`}
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
        <aside
          className={`relative w-72 max-w-[85vw] h-full z-10 transition-transform duration-200 ease-out ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {renderSidebar(false)}
        </aside>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Mở menu điều hướng"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex min-h-11 min-w-11 items-center justify-center -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600/30"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              aria-label={sidebarCollapsed ? 'Mở rộng panel' : 'Thu gọn panel'}
              aria-expanded={!sidebarCollapsed}
              title={sidebarCollapsed ? 'Mở rộng panel' : 'Thu gọn panel'}
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="hidden lg:inline-flex min-h-11 min-w-11 items-center justify-center -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600/30"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-500 hidden sm:inline">DATAHUB</span>
              <span className="text-slate-400 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">{activeNavLabel}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative hidden md:block">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input type="search" aria-label="Tìm kiếm toàn cục" value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setShowSearch(true)}
                placeholder={user.role === 'admin' ? 'Tìm khoa, khóa, tài khoản...' : 'Tìm lớp, nhóm, dự án, tài liệu...'}
                className="w-64 rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm focus:border-red-600 focus:outline-none" />
              {showSearch && searchResults.length > 0 && (
                <div className="absolute right-0 top-full z-40 mt-2 w-96 max-w-[90vw] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                  {searchResults.map((r, i) => (
                    <button key={`${r.type}-${r.id}-${i}`} type="button"
                      onClick={() => { setShowSearch(false); setSearchQuery(''); navigateTo(r.view); }}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-slate-50">
                      <span className="min-w-0"><span className="block truncate font-medium text-slate-900">{r.title}</span>
                      {r.subtitle && <span className="block truncate text-xs text-slate-500">{r.subtitle}</span>}</span>
                      <span className="shrink-0 text-xs font-semibold text-red-700">{r.type}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {user.role !== 'admin' && (
            <div className="relative">
              <button type="button" aria-label="Thông báo" title="Thông báo"
                onClick={() => setShowNotifications((v) => !v)}
                className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100">
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute right-1 top-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold text-white tabular-nums">{unreadCount}</span>
                )}
              </button>
              {showNotifications && (
                <div className="absolute right-0 top-full z-40 mt-2 w-96 max-w-[90vw] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                    <span className="text-sm font-semibold">Thông báo</span>
                    <button type="button" className="btn-neutral btn-sm"
                      onClick={() => {
                        void apiRequest('/api/notifications/read', { method: 'POST', body: JSON.stringify({}) })
                          .then(() => { setUnreadCount(0); setNotifications((list) => list.map((n) => ({ ...n, is_read: 1 }))); })
                          .catch(() => undefined);
                      }}>Đã đọc hết</button>
                  </div>
                  <div className="max-h-96 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-6 text-center text-sm text-slate-500">Chưa có thông báo.</div>
                    ) : notifications.map((n) => (
                      <button key={n.id} type="button"
                        onClick={() => {
                          setShowNotifications(false);
                          void apiRequest('/api/notifications/read', { method: 'POST', body: JSON.stringify({ id: n.id }) }).catch(() => undefined);
                          if (n.link_view) navigateTo(n.link_view as PageView);
                        }}
                        className={`block w-full px-4 py-3 text-left hover:bg-slate-50 ${n.is_read ? '' : 'bg-red-50/70'}`}>
                        <span className="block text-sm font-semibold text-slate-900">{n.title}</span>
                        <span className="block text-xs text-slate-600">{n.body}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            )}
            <button type="button" aria-label={darkMode ? 'Chế độ sáng' : 'Chế độ tối'} title={darkMode ? 'Chế độ sáng' : 'Chế độ tối'}
              onClick={() => setDarkMode((v) => !v)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100">
              {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {activeView === 'dashboard' && <DashboardView user={user} onNavigate={navigateTo} />}
          {activeView === 'projects' && (
            <ProjectsView
              user={user}
              onSelectProjectTasks={(projId) => {
                setTasksFilterProjectId(projId);
                setView('tasks');
              }}
            />
          )}
          {activeView === 'tasks' && (
            <TasksView
              user={user}
              initialProjectId={tasksFilterProjectId}
              onUploadForTask={(projectId, taskId) => {
                setUploadPreset({ projectId, taskId, assetId: null });
                setView('upload');
              }}
            />
          )}
          {activeView === 'upload' && user.role !== 'admin' && (
            <UploadView
              user={user}
              initialProjectId={uploadPreset.projectId}
              initialTaskId={uploadPreset.taskId}
              initialAssetId={uploadPreset.assetId}
              onUploadComplete={() => navigateTo('repository')}
            />
          )}
          {activeView === 'repository' && user.role !== 'admin' && (
            <RepositoryView
              user={user}
              onOpenAssetVersions={(assetId) => {
                setVersionAssetId(assetId);
                setView('versions');
              }}
              onUploadNewVersion={(projectId, taskId, assetId) => {
                setUploadPreset({ projectId, taskId, assetId: assetId || null });
                setView('upload');
              }}
            />
          )}
          {activeView === 'versions' && user.role !== 'admin' && (
            <VersionHistoryView
              user={user}
              initialAssetId={versionAssetId}
              onClearAssetFilter={() => navigateTo('repository')}
            />
          )}
          {activeView === 'members' && <MembersView user={user} />}
          {activeView === 'scores' && <ScoresView user={user} />}
          {activeView === 'admin' && <AdminView user={user} />}
          {activeView === 'hierarchy' && <HierarchyView user={user} />}
          {activeView === 'messages' && <MessagesView user={user} />}
        </main>
        <Modal
          open={Boolean(joinPreview || joinError)}
          title={joinPreview?.kind === 'group' ? 'Tham gia nhóm' : 'Tham gia lớp học phần'}
          onClose={closeJoinPopup}
          busy={joinBusy}
          size="md"
          footer={
            joinPreview?.canJoin ? (
              <>
                <button type="button" disabled={joinBusy} onClick={closeJoinPopup} className="btn-neutral">
                  Hủy
                </button>
                <button type="button" disabled={joinBusy} onClick={confirmJoinClass} className="btn-primary">
                  {joinBusy
                    ? 'Đang tham gia...'
                    : joinPreview.alreadyJoined
                      ? joinPreview.kind === 'group'
                        ? 'Mở Dự án nhóm'
                        : 'Mở Lớp học phần'
                      : joinPreview.kind === 'group'
                        ? 'Xác nhận vào nhóm'
                        : 'Xác nhận tham gia lớp'}
                </button>
              </>
            ) : undefined
          }
        >
          <div className="space-y-4">
            {joinError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {joinError}
              </div>
            )}
            {joinPreview && (
              <>
                <div className="space-y-1">
                  <div className="text-base font-semibold text-slate-900">{joinPreview.className}</div>
                  <div className="text-sm text-slate-600">
                    {[joinPreview.courseName, joinPreview.lecturerName].filter(Boolean).join(' · ')}
                  </div>
                </div>
                {joinPreview.alreadyJoined ? (
                  <p className="text-sm text-slate-700 font-medium">
                    {joinPreview.kind === 'group' ? 'Bạn đã là thành viên của nhóm này.' : 'Bạn đã tham gia lớp học phần này.'}
                  </p>
                ) : joinPreview.canJoin ? (
                  <p className="text-sm text-slate-600">
                    {joinPreview.kind === 'group'
                      ? 'Bạn sẽ vào nhóm này với vai trò thành viên, rồi tự chọn nhiệm vụ của mình trong Dự án nhóm.'
                      : 'Bạn sẽ tham gia lớp với vai trò trưởng nhóm, rồi tự tạo nhóm của mình trong lớp và thêm thành viên.'}
                  </p>
                ) : (
                  <p className="text-sm text-slate-600">
                    {joinPreview.kind === 'group'
                      ? 'QR này chỉ dành cho sinh viên vào nhóm.'
                      : 'QR này chỉ dành cho trưởng nhóm. Tài khoản của bạn không phải trưởng nhóm nên không vào lớp bằng QR này được.'}
                  </p>
                )}
              </>
            )}
          </div>
        </Modal>

        <Modal
          open={showChangePw}
          title="Đổi mật khẩu"
          onClose={() => setShowChangePw(false)}
          busy={pwBusy}
          size="md"
          footer={
            <>
              <button type="button" disabled={pwBusy} onClick={() => setShowChangePw(false)} className="btn-neutral">
                Hủy
              </button>
              <button type="submit" form="change-password-form" disabled={pwBusy} className="btn-primary">
                {pwBusy ? 'Đang cập nhật...' : 'Lưu mật khẩu mới'}
              </button>
            </>
          }
        >
          <form id="change-password-form" onSubmit={handleChangePassword} className="space-y-4">
            {pwError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {pwError}
              </div>
            )}
            {pwOk && (
              <div role="status" className="rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-900">
                {pwOk}
              </div>
            )}
            <div>
              <label htmlFor="cp-current" className="block text-sm font-medium text-slate-700 mb-1.5">
                Mật khẩu hiện tại
              </label>
              <input
                id="cp-current"
                type="password"
                required
                autoComplete="current-password"
                value={curPw}
                onChange={(e) => setCurPw(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="cp-next" className="block text-sm font-medium text-slate-700 mb-1.5">
                Mật khẩu mới (tối thiểu 8 ký tự)
              </label>
              <input
                id="cp-next"
                type="password"
                required
                autoComplete="new-password"
                value={nextPw}
                onChange={(e) => setNextPw(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="cp-confirm" className="block text-sm font-medium text-slate-700 mb-1.5">
                Xác nhận mật khẩu mới
              </label>
              <input
                id="cp-confirm"
                type="password"
                required
                autoComplete="new-password"
                value={confirmPw}
                onChange={(e) => setConfirmPw(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </form>
        </Modal>
      </div>
    </div>
  );
}
