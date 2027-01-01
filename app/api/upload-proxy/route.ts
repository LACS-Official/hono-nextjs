import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth';
import { handleOptions, validateApiKeyWithExpiration } from '@/lib/cors';
import { getImgbedSettings, joinUploadFolder } from '@/lib/imgbed-config';

// OPTIONS 方法处理 CORS 预检请求
export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await authenticateRequest(request)
    const apiKeyResult = validateApiKeyWithExpiration(request)
    const isAuthorized = (authResult.success && authResult.user && isAuthorizedAdmin(authResult.user)) || apiKeyResult.isValid

    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, error: '未授权访问：仅限管理员使用图床上传代理' },
        { status: 401 }
      )
    }
    const { searchParams } = new URL(request.url);
    const formData = await request.formData();

    // 图床地址与令牌：system_settings（category=imgbed）优先，回退环境变量
    const imgbed = await getImgbedSettings();
    const IMGBED_BASE_URL = imgbed.baseUrl;
    const uploadUrl = new URL(`${IMGBED_BASE_URL}/upload`);

    // 默认上传路径作为统一前缀，业务子目录（如 news-covers）置于其下
    const providedFolder = String(formData.get('uploadFolder') || searchParams.get('uploadFolder') || '');
    const mergedFolder = joinUploadFolder(imgbed.defaultFolder, providedFolder);

    // Forward query parameters
    searchParams.forEach((value, key) => {
      if (key === 'uploadFolder') return; // 以合并后的默认路径为准
      uploadUrl.searchParams.append(key, value);
      // Also try appending to formData if not already there,
      // as some servers might expect these in the body
      if (!formData.has(key)) {
        formData.append(key, value);
      }
    });

    if (mergedFolder) {
      uploadUrl.searchParams.set('uploadFolder', mergedFolder);
      formData.set('uploadFolder', mergedFolder);
    }

    console.log(`Proxying upload to: ${uploadUrl.toString()}`);

    // 数据库令牌优先，环境变量回退
    const token = imgbed.token || process.env.IMGBED_TOKEN;
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
    }

    const response = await fetch(uploadUrl.toString(), {
      method: 'POST',
      body: formData,
      headers: headers,
    });

    console.log(`Target server responded with: ${response.status}`);

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Target server error:', errorText);
      return NextResponse.json(
        { success: false, error: `Upload failed: ${response.status}`, details: errorText },
        { status: response.status }
      );
    }

    const result = await response.json();
    return NextResponse.json(result, {
      headers: { 'X-ImgBed-Base-Url': IMGBED_BASE_URL },
    });
  } catch (error) {
    console.error('Upload proxy error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
