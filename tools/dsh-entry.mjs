import { fileURLToPath } from 'node:url';
import { start, address } from './release-server.mjs';

export const name = 'dsh-yidu';
export const inject = ['commands'];
export function apply(ctx, config = {}) {
  let pending;
  const stop = async () => {
    const running = pending;
    pending = undefined;
    const server = await running?.catch(() => undefined);
    server?.close();
  };
  ctx.effect(() => stop);
  ctx.commands.register({
    name:'yidu', description:'打开已读·YIDU 本地画布，使用 /yidu stop 停止服务',
    async handler({rawInput}) {
      const action = rawInput.trim();
      if (action === 'stop') {
        await stop();
        return {kind:'success',text:'已停止插件的画布服务。'};
      }
      if (action) return {kind:'error',text:'请使用 /yidu 或 /yidu stop'};
      try {
        pending ??= start(fileURLToPath(new URL('.', import.meta.url)), config.port ?? 5173);
        const url = address(await pending);
        return {kind:'success',text:'已读·YIDU 已就绪，点击打开画布 '+url+' 。保持 DSH 运行，使用 /yidu stop 关闭。'};
      } catch (error) {
        pending = undefined;
        return {kind:'error',text:error.code==='EADDRINUSE' ? '端口 5173 已占用，请先关闭独立版或其他服务。' : '启动失败，请检查插件安装是否完整。'};
      }
    },
  });
}
