import { DeleteOutlined, ReloadOutlined } from '@ant-design/icons'
import { App, Button, Empty, Popconfirm, Table, Tag } from 'antd'
import type { TableProps } from 'antd'
import { useEffect } from 'react'
import { mistakeStore, useMistakes } from '../lib/store'
import type { MistakeItem } from '../types'

type MistakeRow = MistakeItem

/** 家长端「错题本」面板：展示 AI 点评作业时积累的易错词/易错题，可删除单条；传 subject 时只看该学科 */
export default function MistakePanel({ bookId, subject }: { bookId: string; subject?: string }) {
  const { message } = App.useApp()
  const allMistakes = useMistakes(bookId)
  const mistakes = subject ? allMistakes.filter((item) => item.subject === subject) : allMistakes

  /** 首次进入/切换作业本时拉取最新错题 */
  useEffect(() => {
    if (!bookId) return
    void mistakeStore.refresh(bookId)
  }, [bookId])

  const remove = async (row: MistakeRow) => {
    try {
      await mistakeStore.remove(row.id, bookId)
      message.success('已删除')
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err))
    }
  }

  const columns: TableProps<MistakeRow>['columns'] = [
    { title: '日期', dataIndex: 'sourceDate', width: 96, render: (d: string) => d || '—' },
    ...(subject
      ? []
      : [{ title: '学科', dataIndex: 'subject', width: 88, render: (value: string) => <Tag>{value}</Tag> }]),
    {
      title: '类型',
      dataIndex: 'type',
      width: 88,
      render: (type: MistakeItem['type']) =>
        type === 'word' ? <Tag color="warning">易错词</Tag> : <Tag color="error">易错题</Tag>,
    },
    { title: '内容', dataIndex: 'content', className: 'cell-title' },
    {
      title: '错因 / 正确写法',
      dataIndex: 'note',
      className: 'cell-note',
      ellipsis: true,
      render: (note: string) => note || '—',
    },
    {
      title: '操作',
      width: 90,
      render: (_, row) => (
        <Popconfirm
          title="删除这条错题？"
          okText="删除"
          cancelText="取消"
          okButtonProps={{ danger: true }}
          onConfirm={() => void remove(row)}
        >
          <Button size="small" danger icon={<DeleteOutlined />}>
            删除
          </Button>
        </Popconfirm>
      ),
    },
  ]

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>{subject ? `${subject}错题本` : '错题本'}</h2>
          <p className="panel-sub">AI 点评作业照片时自动积累易错词/易错题，重复内容自动去重</p>
        </div>
        <Button size="small" icon={<ReloadOutlined />} onClick={() => void mistakeStore.refresh(bookId)}>
          刷新
        </Button>
      </div>
      <Table<MistakeRow>
        size="small"
        rowKey="id"
        columns={columns}
        dataSource={mistakes}
        pagination={false}
        className="panel-table"
        locale={{
          emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有错题，去作业详情上传照片让 AI 点评吧" />,
        }}
      />
    </section>
  )
}
