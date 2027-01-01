import { NextRequest, NextResponse } from 'next/server';
import { unifiedDb as db } from '@/lib/unified-db-connection';
import { newsArticles } from '@/lib/info-management-schema';
import { eq } from 'drizzle-orm';
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth';
import { corsResponse, handleOptions } from '@/lib/cors';

// OPTIONS 方法处理 CORS 预检请求
export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}

// GET - 获取单条动态
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')

  try {
    const id = parseInt(params.id);
    if (isNaN(id)) {
      return corsResponse(
        { success: false, error: '无效的ID' },
        { status: 400 },
        origin,
        userAgent
      );
    }

    const item = await db.select().from(newsArticles).where(eq(newsArticles.id, id));
    if (item.length === 0) {
      return corsResponse(
        { success: false, error: '动态不存在' },
        { status: 404 },
        origin,
        userAgent
      );
    }

    return corsResponse({ success: true, data: item[0] }, undefined, origin, userAgent);
  } catch (error) {
    console.error('获取动态失败:', error);
    return corsResponse(
      { success: false, error: '获取动态失败' },
      { status: 500 },
      origin,
      userAgent
    );
  }
}

// PUT - 更新动态（需要管理员权限）
export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')

  try {
    const authResult = await authenticateRequest(request)
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return corsResponse({
        success: false,
        error: authResult.error || 'Authentication required for info management operations'
      }, { status: 401 }, origin, userAgent)
    }

    const id = parseInt(params.id);
    if (isNaN(id)) {
      return corsResponse(
        { success: false, error: '无效的ID' },
        { status: 400 },
        origin,
        userAgent
      );
    }

    const body = await request.json();
    const { title, digest, cover, url, date, top, source } = body;

    const existing = await db.select().from(newsArticles).where(eq(newsArticles.id, id));
    if (existing.length === 0) {
      return corsResponse(
        { success: false, error: '动态不存在' },
        { status: 404 },
        origin,
        userAgent
      );
    }

    const updated = await db
      .update(newsArticles)
      .set({
        title: title !== undefined ? title : existing[0].title,
        digest: digest !== undefined ? digest : existing[0].digest,
        cover: cover !== undefined ? cover : existing[0].cover,
        url: url !== undefined ? url : existing[0].url,
        date: date !== undefined ? date : existing[0].date,
        top: top !== undefined ? (top ? 1 : 0) : existing[0].top,
        source: source !== undefined ? source : existing[0].source,
        updatedAt: new Date()
      })
      .where(eq(newsArticles.id, id))
      .returning();

    return corsResponse({ success: true, data: updated[0] }, undefined, origin, userAgent);
  } catch (error) {
    console.error('更新动态失败:', error);
    return corsResponse(
      { success: false, error: `更新动态失败：${error instanceof Error ? error.message : '未知数据库错误'}` },
      { status: 500 },
      origin,
      userAgent
    );
  }
}

// DELETE - 删除动态（需要管理员权限）
export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')

  try {
    const authResult = await authenticateRequest(request)
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return corsResponse({
        success: false,
        error: authResult.error || 'Authentication required for info management operations'
      }, { status: 401 }, origin, userAgent)
    }

    const id = parseInt(params.id);
    if (isNaN(id)) {
      return corsResponse(
        { success: false, error: '无效的ID' },
        { status: 400 },
        origin,
        userAgent
      );
    }

    const deleted = await db
      .delete(newsArticles)
      .where(eq(newsArticles.id, id))
      .returning();

    if (deleted.length === 0) {
      return corsResponse(
        { success: false, error: '动态不存在' },
        { status: 404 },
        origin,
        userAgent
      );
    }

    return corsResponse({ success: true, data: deleted[0] }, undefined, origin, userAgent);
  } catch (error) {
    console.error('删除动态失败:', error);
    return corsResponse(
      { success: false, error: `删除动态失败：${error instanceof Error ? error.message : '未知数据库错误'}` },
      { status: 500 },
      origin,
      userAgent
    );
  }
}
