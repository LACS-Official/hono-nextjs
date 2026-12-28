import { useCallback } from 'react'

/**
 * 登录日志 Hook
 * 登录成功后调用 /api/login-logs 上报；
 * 用户身份、IP、设备信息与会话标识全部由服务端会话与请求头推导，前端不再提交任何身份字段。
 */
export const useLoginLog = () => {
  const recordLoginLog = useCallback(async () => {
    try {
      const response = await fetch('/api/login-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        console.error('记录登录日志失败:', errorData.error || response.status)
      }
    } catch (error) {
      console.error('记录登录日志失败:', error)
    }
  }, [])

  return { recordLoginLog }
}
