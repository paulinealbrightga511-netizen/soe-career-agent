"use client";

import { useState } from "react";

export default function ClearLocal() {
  const [done, setDone] = useState(false);

  function clear() {
    try {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith("guoqiu.")) localStorage.removeItem(k);
      }
      for (const k of Object.keys(sessionStorage)) {
        if (k.startsWith("guoqiu.")) sessionStorage.removeItem(k);
      }
      setDone(true);
    } catch {
      setDone(false);
    }
  }

  return (
    <div>
      <button className="btn btn-ghost" onClick={clear} type="button">
        清除本设备记录
      </button>
      {done && (
        <p className="note" style={{ marginTop: 8 }}>
          已清除本机保存的画像、岗位、任务状态与面试草稿。服务器上的面试记录不会因此删除。
        </p>
      )}
    </div>
  );
}
