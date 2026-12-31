'use client'

import React from 'react'
import EmailCard from './email-card'
import WebhookCard from './webhook-card'
import AlertEmailCard from './alert-email-card'

export default function NotificationsTab() {
  return (
    <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-2">
      <EmailCard />
      <WebhookCard />
      <AlertEmailCard />
    </div>
  )
}
