'use client'

import React from 'react'
import { RefreshCw } from 'lucide-react'
import DbFailoverPanel from '@/components/DbFailoverPanel'
import NeonRealtimePanel from '@/components/NeonRealtimePanel'
import { SettingCard } from './setting-ui'
import McpCard from './mcp-card'
import GithubCard from './github-card'
import AutoTaskCard from './auto-task-card'
import AiCard from './ai-card'

export default function IntegrationsTab() {
  return (
    <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-2">
      {/* 多数据库自动故障转移：核心运维面板，占满整行 */}
      <SettingCard
        icon={RefreshCw}
        tone="blue"
        title="多数据库自动故障转移"
        description="主库 402 / 断连自动切换备库，恢复后自动回切；Supabase 仅用于 Auth 与系统设置，不参与业务数据"
        className="xl:col-span-2"
        contentClassName="p-4"
      >
        <DbFailoverPanel />
      </SettingCard>

      <AutoTaskCard />

      <AiCard />

      <McpCard />

      <div className="xl:col-span-2">
        <GithubCard />
      </div>

      <div className="xl:col-span-2">
        <NeonRealtimePanel />
      </div>
    </div>
  )
}
