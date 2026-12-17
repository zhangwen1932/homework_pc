import { Alert, Card, Spin, Table, Typography } from 'antd'
import type { TableProps } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { type AdminLlmUsage, type LlmConfigView } from './types'

/** LLM 运维面板（admin 任务 6.5）：配置由服务端环境变量唯一提供，此处只读展示配置状态与用量 */
export default function LlmPanel() {
  const [config, setConfig] = useState<LlmConfigView | null>(null)
  const [usage, setUsage] = useState<AdminLlmUsage | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [configData, usageData] = await Promise.all([
        api.get<LlmConfigView>('/api/llm/config'),
        api.get<AdminLlmUsage>('/api/admin/llm/usage'),
      ])
      setConfig(configData)
      setUsage(usageData)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const periodColumns: TableProps<AdminLlmUsage['byPeriod'][number]>['columns'] = [
    { title: '周期（UTC 日）', dataIndex: 'period', key: 'period' },
    { title: '请求数', dataIndex: 'requests', key: 'requests' },
    { title: 'tokens', dataIndex: 'tokens', key: 'tokens' },
  ]
  const accountColumns: TableProps<AdminLlmUsage['byAccount'][number]>['columns'] = [
    { title: '账号', dataIndex: 'username', key: 'username' },
    { title: '请求数', dataIndex: 'requests', key: 'requests' },
    { title: 'tokens', dataIndex: 'tokens', key: 'tokens' },
  ]

  return (
    <div className="console-stack">
      {error && <Alert type="error" showIcon message={error} />}
      <Card size="small" title="模型配置">
        {!config ? (
          <Spin />
        ) : (
          <div className="config-current">
            <p>
              当前模型：<code>{config.model}</code>
            </p>
            <p>
              API Key：
              {config.hasApiKey ? <code>{config.apiKeyPreview}</code> : <span className="console-muted">未配置（no_key）</span>}
            </p>
            <Typography.Text type="secondary">
              模型与 Key 由服务端环境变量唯一提供（OPENAI_MODEL / OPENAI_API_KEY），更换须修改 env 并重启服务；本面板只读，无编辑入口。
            </Typography.Text>
          </div>
        )}
      </Card>
      <Card size="small" title="用量（按日）">
        <Table size="small" rowKey="period" columns={periodColumns} dataSource={usage?.byPeriod ?? []} pagination={false} />
      </Card>
      <Card size="small" title="用量（按账号）">
        <Table size="small" rowKey="accountId" columns={accountColumns} dataSource={usage?.byAccount ?? []} pagination={false} />
      </Card>
    </div>
  )
}
