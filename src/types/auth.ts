/** 身份与会话契约类型（与后端 identity-and-access 规格对齐，任务 8.2） */

export type AccountRole = 'parent' | 'child' | 'admin'

export interface AccountIdentity {
  accountId: string
  username: string
  role: AccountRole
  familyId: string
  /** 孩子账号关联的学生 id */
  studentId?: string
}

export interface LoginResponse {
  ok: true
  account: AccountIdentity
}

export interface MeResponse {
  ok: true
  account: AccountIdentity
}

/** 后端统一错误信封（任务 8.2） */
export interface ApiErrorBody {
  ok: false
  error: {
    code: string
    message: string
    requestId?: string
  }
}
