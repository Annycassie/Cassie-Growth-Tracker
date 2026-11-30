家人共享版部署说明
1. 把整个 netlify-site 文件夹放到 GitHub 仓库,在 Netlify 选 Import from Git(不要拖拽 index.html,拖拽不会部署云函数)。
   或者:npm i -g netlify-cli && netlify deploy --prod
2. 部署后,在 App「设置 → 家人共享」输入同一个家庭口令,所有家人用同一个网址和口令即可。
注意:同时保存可能互相覆盖少量改动;超过 4.5MB 的单个文件只留在本机。

防猜口令:同一来源(IP)猜错/用已存在的口令创建,累计 2 次后,该来源被拒绝 24 小时(参数在 netlify/lib/core.mjs 的 MAX_FAIL / LOCK_MS)。
第一位家人选「创建」,其他人选「加入」。
