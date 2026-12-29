/**
 * 仓库根目录 Vercel Serverless 统一入口：
 * 推送到 Vercel 后，/api/* 自动由本文件转发至 backend/api/[...route].js，
 * 与前端静态页面共享同一个免费 *.vercel.app 域名，免自购服务器与域名。
 */
export { default } from '../backend/api/[...route].js';
