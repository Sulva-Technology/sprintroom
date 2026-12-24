import { ReactNode } from 'react'
import { Sidebar } from '@/components/app-shell/sidebar'
import { Topbar } from '@/components/app-shell/topbar'
import { MobileNav } from '@/components/app-shell/mobile-nav'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { getActiveFocusSession } from '@/app/actions/focus'
import { getWorkspaces } from '@/app/actions/workspaces'
import { resolveActiveWorkspaceId } from '@/lib/workspace/active-workspace'
import { canEditWorkspace } from '@/app/actions/roles'
import { getRecentProjects } from '@/app/actions/projects'
import { FocusTubeProvider } from '@/components/focus/focus-tube-provider'
import { noIndexMetadata } from "@/lib/seo";

export const metadata = noIndexMetadata;

import { OfflineProvider } from '@/components/offline/offline-provider'
import { AlarmManager } from '@/components/dashboard/alarm-manager'
import { RealtimePulse } from '@/components/app-shell/realtime-pulse'
import { CacheWriter } from '@/components/offline/cache-writer'
import { RouteWarmer } from '@/components/offline/route-warmer'
import { TimezoneSync } from '@/components/app-shell/timezone-sync'

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()

  if (error || !user) {
    redirect('/login')
  }

  // Fetch basic user profile
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single()

  // Fetch real workspaces and recent projects
  const workspaces = await getWorkspaces()
  // Same resolver every page uses, so the switcher highlights the workspace the
  // pages are actually scoped to — even before the cookie has ever been set.
  const activeWorkspaceId = await resolveActiveWorkspaceId()
  const canEdit = activeWorkspaceId ? await canEditWorkspace(activeWorkspaceId) : false
  // Unread inbox count for the bell. Missing table (migration not pushed yet)
  // simply yields no count.
  const { count: unreadCount } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .is('read_at', null)
  const recentProjects = await getRecentProjects()

  // Check for active pomodoro session
  const activeFocus = await getActiveFocusSession()

  return (
    <OfflineProvider>
      <div className="flex h-screen overflow-hidden bg-[#F7F8FA] font-sans selection:bg-primary/20">
        <AlarmManager hourlyNudges={profile?.rhythm_nudges_enabled ?? false} />
        <TimezoneSync savedTimezone={profile?.timezone} />
        <RealtimePulse workspaceId={activeWorkspaceId} userId={user.id} />
        <Sidebar user={user} profile={profile} workspaces={workspaces} activeWorkspaceId={activeWorkspaceId} recentProjects={recentProjects} />

        <div className="flex flex-col flex-1 w-full min-w-0 relative">
          <Topbar user={user} profile={profile} activeFocus={activeFocus} workspaces={workspaces} activeWorkspaceId={activeWorkspaceId} canEdit={canEdit} unreadCount={unreadCount ?? 0} />

          <main className="flex-1 overflow-auto p-4 md:p-8 md:pt-4 outline-none pb-24 md:pb-8" tabIndex={-1}>
            <div className="max-w-6xl mx-auto">
              {children}
            </div>
          </main>
        </div>

        <MobileNav />
        <FocusTubeProvider initialSession={activeFocus} userId={user.id} />
        <CacheWriter workspaces={workspaces} projects={recentProjects} />
        <RouteWarmer projectIds={(recentProjects || []).map((project: any) => project.id)} />
      </div>
    </OfflineProvider>
  )
}
