import { CameraOutlined, CloseOutlined, PictureOutlined } from '@ant-design/icons'
import { App as AntdApp, Alert, Button, Empty, Image as AntImage } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useRef, useState } from 'react'
import { runAgent } from '../../lib/agent'
import { compressImage } from '../../lib/image'
import { bookStore, homeworkStore, mistakeStore } from '../../lib/store'
import type { HomeworkItem, MistakeItem } from '../../types'

/** 一次最多点评的照片数（多张可覆盖作业的不同部分） */
const MAX_PHOTOS = 4

/** 点评照片落库上限（与后端 review_images 截断一致） */
const MAX_SAVED = 36

interface AiReviewPanelProps {
  /** 当前详情页的作业 */
  item: HomeworkItem
  /** AI 写完评语后回调详情页刷新数据 */
  onUpdated: (fresh: HomeworkItem) => void
}

/** 作业详情页的 AI 点评：拍下这份作业的完成情况上传，照片落库并由 AI 写入评语与优化空间 */
export default function AiReviewPanel({ item, onUpdated }: AiReviewPanelProps) {
  const { message } = AntdApp.useApp()
  const [photos, setPhotos] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState('')
  const [traceSummaries, setTraceSummaries] = useState<string[]>([])
  /** 这份作业已积累的错题/易错词（点评后刷新） */
  const [mistakes, setMistakes] = useState<MistakeItem[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    mistakeStore
      .getByHomework(item.id)
      .then((items) => {
        if (alive) setMistakes(items)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [item.id])

  const pickPhotos = async (files: FileList | null) => {
    if (!files?.length) return
    const picked: string[] = []
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue
      try {
        picked.push(await compressImage(file))
      } catch (error) {
        console.error('图片处理失败', error)
      }
    }
    setPhotos((prev) => [...prev, ...picked].slice(0, MAX_PHOTOS))
  }

  /** 删除一张已保存的点评照片：过滤后重新 PATCH 落库 */
  const removeSavedPhoto = async (index: number) => {
    const next = (item.reviewImages ?? []).filter((_, i) => i !== index)
    try {
      await homeworkStore.patch(item.id, { reviewImages: next })
      onUpdated(homeworkStore.getById(item.id) ?? item)
      message.success('已删除该照片')
    } catch (error) {
      console.error('点评照片删除失败', error)
      message.error('删除失败，请检查后端服务')
    }
  }

  const run = async () => {
    if (!photos.length || running) return
    setRunning(true)
    setResult('')
    setTraceSummaries([])
    try {
      /** 照片先落库（与已有点评照片合并，超出上限截断），这样即使 AI 点评失败照片也不会丢 */
      const merged = [...(item.reviewImages ?? []), ...photos].slice(-MAX_SAVED)
      try {
        await homeworkStore.patch(item.id, { reviewImages: merged })
        onUpdated(homeworkStore.getById(item.id) ?? item)
      } catch (error) {
        console.error('点评照片保存失败', error)
        message.error('点评照片保存失败，请检查后端服务')
      }

      const bookName = bookStore.getAll().find((book) => book.id === item.bookId)?.name
      const res = await runAgent(
        `请点评这份作业：《${item.title}》（${item.subject}，id=${item.id}）。` +
          `上传的照片是这份作业的完成情况，读图后直接调用 review_homework 工具（id 参数传 ${item.id}）写入评语和优化空间；` +
          `再从照片里找出写错的内容，调用 save_mistakes 工具（id 传 ${item.id}，subject 传 ${item.subject}）积累进错题本；` +
          `最后用一两句话总结点评结论。`,
        { date: item.date, bookId: item.bookId ?? '', bookName },
        photos,
      )
      setResult(res.reply)
      setTraceSummaries(res.trace.filter((trace) => trace.ok).map((trace) => trace.summary))
      setPhotos([])
      onUpdated(homeworkStore.getById(item.id) ?? item)
      /** 点评可能积累/更新了错题，刷新回显 */
      mistakeStore
        .getByHomework(item.id)
        .then(setMistakes)
        .catch(() => {})
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="ai-review">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          void pickPhotos(event.target.files)
          event.target.value = ''
        }}
      />
      <div className="review-pick">
        <Button icon={<PictureOutlined />} onClick={() => fileRef.current?.click()} disabled={running}>
          选择照片（最多 {MAX_PHOTOS} 张）
        </Button>
        <Button
          type="primary"
          icon={<CameraOutlined />}
          onClick={() => void run()}
          loading={running}
          disabled={!photos.length}
        >
          开始 AI 点评
        </Button>
      </div>

      {photos.length > 0 && (
        <div className="review-previews">
          {photos.map((photo, index) => (
            <div key={`${index}-${photo.length}`} className="review-thumb">
              <AntImage
                src={photo}
                alt={`作业照片${index + 1}`}
                width={72}
                height={72}
                style={{ borderRadius: 8, objectFit: 'cover' }}
              />
              {!running && (
                <Button
                  size="small"
                  shape="circle"
                  danger
                  className="review-thumb-remove"
                  icon={<CloseOutlined />}
                  onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== index))}
                />
              )}
            </div>
          ))}
        </div>
      )}

      {running && <Alert className="review-running" type="info" showIcon message="AI 正在识别照片并撰写点评…" />}

      {result && (
        <div className="review-result">
          <div className="review-result-text">{result}</div>
          {traceSummaries.length > 0 && (
            <ul className="review-trace">
              {traceSummaries.map((summary) => (
                <li key={summary}>{summary}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 已保存的点评照片：落库即展示（即使 AI 点评尚未完成），点击可放大，右上角 X 可删除 */}
      {item.reviewImages?.length ? (
        <div className="ai-review-saved">
          <div className="feedback-label">已保存照片（{item.reviewImages.length} 张）</div>
          <div className="review-previews is-saved">
            <AntImage.PreviewGroup>
              {item.reviewImages.map((src, index) => (
                <div key={index} className="review-thumb">
                  <AntImage
                    src={src}
                    alt={`点评照片${index + 1}`}
                    width={72}
                    height={72}
                    style={{ borderRadius: 8, objectFit: 'cover' }}
                  />
                  {!running && (
                    <Button
                      size="small"
                      shape="circle"
                      danger
                      className="review-thumb-remove"
                      icon={<CloseOutlined />}
                      onClick={() => void removeSavedPhoto(index)}
                    />
                  )}
                </div>
              ))}
            </AntImage.PreviewGroup>
          </div>
        </div>
      ) : null}

      {item.feedbackAt ? (
        <div className="ai-review-existing">
          {item.feedback && (
            <div className="feedback-block">
              <div className="feedback-label">AI 评语</div>
              <p>{item.feedback}</p>
            </div>
          )}
          {item.feedbackSuggestion && (
            <div className="feedback-block is-suggestion">
              <div className="feedback-label">优化空间</div>
              <p>{item.feedbackSuggestion}</p>
            </div>
          )}
          <div className="feedback-time">点评时间 {dayjs(item.feedbackAt).format('YYYY-MM-DD HH:mm')}</div>
        </div>
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有 AI 点评，上传照片试试" />
      )}

      {/* 这份作业积累的错题/易错词（AI 点评时自动沉淀） */}
      {mistakes.length > 0 && (
        <div className="ai-review-mistakes">
          <div className="feedback-label">积累的错题（{mistakes.length} 条）</div>
          <ul className="mistake-list">
            {mistakes.map((mk) => (
              <li key={mk.id}>
                <span className={`mistake-tag is-${mk.type}`}>{mk.type === 'word' ? '易错词' : '易错题'}</span>
                <span className="mistake-content">{mk.content}</span>
                {mk.note && <span className="mistake-note">{mk.note}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
