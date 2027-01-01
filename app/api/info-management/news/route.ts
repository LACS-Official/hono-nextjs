import { NextRequest, NextResponse } from 'next/server';
import { unifiedDb as db } from '@/lib/unified-db-connection';
import { newsArticles } from '@/lib/info-management-schema';
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth';
import { corsResponse, handleOptions } from '@/lib/cors';
import { desc } from 'drizzle-orm';

// OPTIONS 方法处理 CORS 预检请求
export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}

// GET - 获取所有动态（公开：官网首页轮播与新闻页读取）
export async function GET(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')

  try {
    const items = await db
      .select()
      .from(newsArticles)
      .orderBy(desc(newsArticles.top), desc(newsArticles.date));
    return corsResponse({ success: true, data: items }, undefined, origin, userAgent);
  } catch (error) {
    console.error('获取动态列表失败:', error);
    return corsResponse(
      { success: false, error: '获取动态列表失败' },
      { status: 500 },
      origin,
      userAgent
    );
  }
}

// POST - 新增动态（需要管理员权限）
export async function POST(request: NextRequest) {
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

    const body = await request.json();
    const { title, digest, cover, url, date, top, source } = body;

    if (!title || !url || !date) {
      return corsResponse(
        { success: false, error: '缺少必要字段（title/url/date）' },
        { status: 400 },
        origin,
        userAgent
      );
    }

    const newItem = await db
      .insert(newsArticles)
      .values({
        title,
        digest: digest || '',
        cover: cover || '',
        url,
        date,
        top: top ? 1 : 0,
        source: source || '微信公众号',
        updatedAt: new Date()
      })
      .returning();

    return corsResponse({ success: true, data: newItem[0] }, undefined, origin, userAgent);
  } catch (error) {
    console.error('创建动态失败:', error);
    return corsResponse(
      { success: false, error: `创建动态失败：${error instanceof Error ? error.message : '未知数据库错误'}` },
      { status: 500 },
      origin,
      userAgent
    );
  }
}
