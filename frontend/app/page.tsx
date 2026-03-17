'use client';

import DashboardArea from '@/components/DashboardArea';
import SidebarChat from '@/components/SidebarChat';

export default function Home() {
  return (
    <div className="flex bg-zinc-950 h-screen w-full relative overflow-hidden">
      {/* Main Dashboard Area */}
      <main className="flex-1 w-full min-w-0 h-full">
        <DashboardArea />
      </main>

      {/* AI Conversational Sidebar — fixed width matching Stitch */}
      <aside className="w-[380px] shrink-0 hidden lg:block h-full border-l border-zinc-800/50">
        <SidebarChat />
      </aside>
    </div>
  );
}
