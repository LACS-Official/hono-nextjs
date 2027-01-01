'use client'

import React, { useState } from 'react'
import { FolderSync, Github, PlayCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import NeonRealtimePanel from '@/components/NeonRealtimePanel'
import { SettingCard } from './setting-ui'
import McpCard from './mcp-card'
import GithubCard from './github-card'
import AutoTaskCard from './auto-task-card'
import AiCard from './ai-card'
import ImgbedCard from './imgbed-card'

/**
 * 服务与集成：
 * - AI 服务 / 图床服务 / MCP 常驻卡片
 * - GitHub 同步、夸克归档自动化改为弹窗打开（避免页面过长）
 * - 多数据库故障转移已移至「数据与维护」
 */
export default function IntegrationsTab() {
  const [openPanel, setOpenPanel] = useState<null | 'github' | 'autotask'>(null)

  return (
    <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-2">
      <AutoTaskLauncher onOpen={() => setOpenPanel('autotask')} />

      <AiCard />

      <ImgbedCard />

      <McpCard />

      <GithubLauncher onOpen={() => setOpenPanel('github')} />

      <div className="xl:col-span-2">
        <NeonRealtimePanel />
      </div>

      {/* GitHub 同步弹窗 */}
      <Dialog open={openPanel === 'github'} onOpenChange={(o) => !o && setOpenPanel(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>GitHub 同步</DialogTitle>
            <DialogDescription>仓库同步与发布相关配置</DialogDescription>
          </DialogHeader>
          <GithubCard />
        </DialogContent>
      </Dialog>

      {/* 夸克归档自动化弹窗 */}
      <Dialog open={openPanel === 'autotask'} onOpenChange={(o) => !o && setOpenPanel(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>夸克归档自动化</DialogTitle>
            <DialogDescription>自动同步与归档任务配置</DialogDescription>
          </DialogHeader>
          <AutoTaskCard />
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** 夸克归档入口卡片（点击弹窗打开完整配置） */
function AutoTaskLauncher({ onOpen }: { onOpen: () => void }) {
  return (
    <SettingCard
      icon={FolderSync}
      tone="amber"
      title="夸克归档自动化"
      description="自动同步与归档任务，点击打开完整配置"
      contentClassName="p-4"
    >
      <Button variant="outline" size="sm" onClick={onOpen}>
        <PlayCircle className="h-4 w-4 mr-1.5" />
        打开配置
      </Button>
    </SettingCard>
  )
}

/** GitHub 同步入口卡片（点击弹窗打开完整配置） */
function GithubLauncher({ onOpen }: { onOpen: () => void }) {
  return (
    <SettingCard
      icon={Github}
      tone="zinc"
      title="GitHub 同步"
      description="仓库同步与发布，点击打开完整配置"
      contentClassName="p-4"
    >
      <Button variant="outline" size="sm" onClick={onOpen}>
        <PlayCircle className="h-4 w-4 mr-1.5" />
        打开配置
      </Button>
    </SettingCard>
  )
}
