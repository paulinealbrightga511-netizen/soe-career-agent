"use client";

import { useEffect, useMemo, useState } from "react";

type Group = {
  code: string;
  name: string;
  categories: { name: string; majors: string[] }[];
};

export type StoredProfile = {
  graduationYear: number;
  graduationMonth?: number;
  degree: "本科" | "硕士" | "博士";
  school: string;
  majorCategory: string;
  major: string;
  certificates: string[];
  experiences?: string;
  employmentStatus?: "未就业" | "已就业" | "未知";
};

export const PROFILE_KEY = "guoqiu.profile.v1";

export default function ProfileForm({ groups }: { groups: Group[] }) {
  const [year, setYear] = useState(2027);
  const [month, setMonth] = useState(6);
  const [employment, setEmployment] = useState<NonNullable<StoredProfile["employmentStatus"]>>("未知");
  const [degree, setDegree] = useState<StoredProfile["degree"]>("本科");
  const [school, setSchool] = useState("示例大学");
  const [category, setCategory] = useState("计算机类");
  const [major, setMajor] = useState("软件工程");
  const [certs, setCerts] = useState("");
  const [exp, setExp] = useState("");
  const [saved, setSaved] = useState<StoredProfile | null>(null);

  const categories = useMemo(() => groups.flatMap((g) => g.categories), [groups]);
  const majors = useMemo(
    () => categories.find((c) => c.name === category)?.majors ?? [],
    [categories, category],
  );

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as StoredProfile;
      setYear(p.graduationYear);
      setMonth(p.graduationMonth ?? 6);
      setEmployment(p.employmentStatus ?? "未知");
      setDegree(p.degree);
      setSchool(p.school);
      setCategory(p.majorCategory);
      setMajor(p.major);
      setCerts((p.certificates ?? []).join("、"));
      setExp(p.experiences ?? "");
      setSaved(p);
    } catch {
      /* ignore broken local data */
    }
  }, []);

  function save() {
    const p: StoredProfile = {
      graduationYear: year,
      graduationMonth: month,
      employmentStatus: employment,
      degree,
      school: school.trim() || "未填写",
      majorCategory: category,
      major: major.trim() || majors[0] || "",
      certificates: certs
        .split(/[、,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      experiences: exp.trim() || undefined,
    };
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
    setSaved(p);
  }

  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="side-card" style={{ padding: 26 }}>
        <h3 style={{ marginBottom: 18 }}>确认你的画像</h3>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="year">毕业届别</label>
            <select
              id="year"
              className="select"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {[2025, 2026, 2027, 2028, 2029].map((y) => (
                <option key={y} value={y}>
                  {y} 届
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="degree">学历</label>
            <select
              id="degree"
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
            <label htmlFor="month">毕业月份</label>
            <select id="month" className="select" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {m} 月
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="employment">就业状态</label>
            <select
              id="employment"
              className="select"
              value={employment}
              onChange={(e) => setEmployment(e.target.value as NonNullable<StoredProfile["employmentStatus"]>)}
            >
              <option value="未知">暂不填写</option>
              <option value="未就业">未就业</option>
              <option value="已就业">已就业</option>
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="school">学校</label>
          <input
            id="school"
            className="input"
            value={school}
            onChange={(e) => setSchool(e.target.value)}
            placeholder="例如：XX大学"
          />
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="category">专业类</label>
            <select
              id="category"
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
            <label htmlFor="major">具体专业</label>
            <select
              id="major"
              className="select"
              value={major}
              onChange={(e) => setMajor(e.target.value)}
            >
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
          <label htmlFor="certs">证书（可选，用顿号分隔）</label>
          <input
            id="certs"
            className="input"
            value={certs}
            onChange={(e) => setCerts(e.target.value)}
            placeholder="例如：CET-6、计算机二级、初级会计师"
          />
        </div>

        <div className="field">
          <label htmlFor="exp">项目/实习经历（可选，一两句话）</label>
          <textarea
            id="exp"
            className="textarea"
            value={exp}
            onChange={(e) => setExp(e.target.value)}
            placeholder="只写你愿意公开的事实，不要填身份证、手机号等敏感信息"
          />
        </div>

        <button className="btn btn-primary" onClick={save} style={{ width: "100%" }}>
          保存并确认画像
        </button>
        <p className="note" style={{ marginTop: 12 }}>
          画像默认保存在你的浏览器；点击“核对资格”或“开始面试”时，相关字段会发送到本站服务器，并传给
          DeepSeek 模型用于生成解释。服务器不长期保存画像；面试记录会保存，可在面试页删除。
        </p>
      </div>

      <div>
        {saved ? (
          <div className="side-card" style={{ padding: 26 }}>
            <h3>当前画像</h3>
            <dl className="kv">
              <dt>届别</dt>
              <dd>
                {saved.graduationYear} 届
                {saved.graduationMonth ? ` · ${saved.graduationMonth} 月毕业` : ""}
              </dd>
              <dt>学历</dt>
              <dd>{saved.degree}</dd>
              <dt>学校</dt>
              <dd>{saved.school}</dd>
              <dt>专业</dt>
              <dd>
                {saved.majorCategory} / {saved.major}
              </dd>
              <dt>证书</dt>
              <dd>{saved.certificates.length ? saved.certificates.join("、") : "未填写"}</dd>
            </dl>
            <a className="btn btn-primary" href="/agent" style={{ width: "100%", marginTop: 18 }}>
              去核对岗位资格 →
            </a>
          </div>
        ) : (
          <div className="empty">
            <p className="empty-title">还没有确认画像</p>
            <p className="empty-desc">
              填写左侧信息并保存后，能力 A 才能逐条核对岗位条件。没有画像也可以用企业目录和岗位库。
            </p>
          </div>
        )}

        <div className="side-card" style={{ marginTop: 16 }}>
          <h3>为什么只问这些</h3>
          <p className="note" style={{ margin: 0 }}>
            资格核对只需要届别、学历、专业类与证书。性别、民族、健康、身份证等信息不从姓名或照片推断，也不要求你填写。
          </p>
        </div>
      </div>
    </div>
  );
}
