"use client";

import { useEffect, useMemo, useState } from "react";
import { PROFILE_KEY, type StoredProfile } from "./profile-form";

type Group = { code: string; name: string; categories: { name: string; majors: string[] }[] };

const FALLBACK: Group[] = [
  {
    code: "08",
    name: "工学",
    categories: [
      {
        name: "计算机类",
        majors: ["计算机科学与技术", "软件工程", "网络工程", "信息安全", "人工智能", "数据科学与大数据技术"],
      },
      { name: "电子信息类", majors: ["电子信息工程", "通信工程"] },
      { name: "自动化类", majors: ["自动化"] },
    ],
  },
];

export default function QuickProfile({
  onSaved,
  hint,
}: {
  onSaved: (p: StoredProfile) => void;
  hint?: string;
}) {
  const [groups, setGroups] = useState<Group[]>(FALLBACK);
  const [year, setYear] = useState(2027);
  const [month, setMonth] = useState(6);
  const [degree, setDegree] = useState<StoredProfile["degree"]>("本科");
  const [category, setCategory] = useState("计算机类");
  const [major, setMajor] = useState("软件工程");
  const [certs, setCerts] = useState("");
  const [employment, setEmployment] = useState<NonNullable<StoredProfile["employmentStatus"]>>("未知");
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/majors")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.groups) && d.groups.length) setGroups(d.groups);
      })
      .catch(() => undefined);
  }, []);

  const categories = useMemo(() => groups.flatMap((g) => g.categories), [groups]);
  const majors = useMemo(
    () => categories.find((c) => c.name === category)?.majors ?? [],
    [categories, category],
  );

  function save() {
    if (!major.trim()) {
      setErr("请选择具体专业。");
      return;
    }
    const p: StoredProfile = {
      graduationYear: year,
      graduationMonth: month,
      employmentStatus: employment,
      degree,
      school: "未填写",
      majorCategory: category,
      major,
      certificates: certs
        .split(/[、,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    };
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
    onSaved(p);
  }

  return (
    <div className="side-card" style={{ padding: 24 }}>
      <div className="ws-label">先补一份画像，不用离开当前岗位</div>
      <p className="note" style={{ marginTop: 0, marginBottom: 16 }}>
        {hint ?? "资格核对需要届别、学历、专业类与证书。画像保存在浏览器，核对时发送必要字段给服务器与模型。"}
      </p>
      {err && <div className="toast toast-err">{err}</div>}

      <div className="form-grid">
        <div className="field">
          <label>毕业届别</label>
          <select className="select" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[2025, 2026, 2027, 2028, 2029].map((y) => (
              <option key={y} value={y}>
                {y} 届
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>毕业月份</label>
          <select className="select" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {m} 月
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>学历</label>
          <select
            className="select"
            value={degree}
            onChange={(e) => setDegree(e.target.value as StoredProfile["degree"])}
          >
            <option>本科</option>
            <option>硕士</option>
            <option>博士</option>
          </select>
        </div>
        <div className="field">
          <label>就业状态</label>
          <select
            className="select"
            value={employment}
            onChange={(e) => setEmployment(e.target.value as NonNullable<StoredProfile["employmentStatus"]>)}
          >
            <option value="未知">暂不填写</option>
            <option value="未就业">未就业</option>
            <option value="已就业">已就业</option>
          </select>
        </div>
        <div className="field">
          <label>专业类</label>
          <select
            className="select"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              const first = categories.find((c) => c.name === e.target.value)?.majors[0];
              if (first) setMajor(first);
            }}
          >
            {groups.map((g) => (
              <optgroup key={g.code} label={g.name}>
                {g.categories.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <label>具体专业</label>
          <select className="select" value={major} onChange={(e) => setMajor(e.target.value)}>
            {majors.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
            {!majors.length && <option value="">请先选择专业类</option>}
          </select>
        </div>
      </div>

      <div className="field">
        <label>证书（可选，顿号分隔）</label>
        <input
          className="input"
          value={certs}
          onChange={(e) => setCerts(e.target.value)}
          placeholder="例如：CET-6、计算机二级"
        />
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn btn-primary" onClick={save}>
          保存并继续
        </button>
        <a className="section-link" href="/profile">
          填写更完整的画像
        </a>
      </div>
    </div>
  );
}
