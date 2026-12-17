import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  type Location,
} from "react-router";
import { AppLayout } from "@/components/layout";
import { PageSpinner } from "@/components/ui/spinner";
import { LoginPage, RegisterPage } from "@/pages/auth";
import { ExplorePage, FeedPage } from "@/pages/feed";
import { NotificationsPage } from "@/pages/notifications";
import { PostModal, PostPage } from "@/pages/post";
import { ProfilePage } from "@/pages/profile";
import { SearchPage, TagPage } from "@/pages/search";
import { SettingsPage } from "@/pages/settings";
import { useMe } from "@/lib/queries";

function RequireAuth() {
  const { data: me, isLoading } = useMe();
  const location = useLocation();
  if (isLoading) return <PageSpinner />;
  if (!me)
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/**
 * Links into a post from a grid or the feed carry `state.background`: the
 * page underneath keeps rendering and the post opens as a modal with its own
 * URL (shareable, and the back button closes it). Opening /p/:id directly
 * renders the full page instead.
 */
function AppRoutes() {
  const location = useLocation();
  const background = (location.state as { background?: Location } | null)?.background;
  return (
    <>
      <Routes location={background ?? location}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route index element={<FeedPage />} />
            <Route path="explore" element={<ExplorePage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="tags/:tag" element={<TagPage />} />
            <Route path="u/:username" element={<ProfilePage />} />
            <Route path="p/:id" element={<PostPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
      </Routes>
      {background && (
        <Routes>
          <Route path="/p/:id" element={<PostModal />} />
        </Routes>
      )}
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
