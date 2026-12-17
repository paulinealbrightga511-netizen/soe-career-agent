import ProfileForm from "@/components/profile-form";
import { majorGroups } from "@/lib/majors";

export const dynamic = "force-dynamic";

export default function ProfilePage() {
  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 求职画像
          </div>
          <h1>求职画像</h1>
          <p>
            只收集资格核对真正需要的字段：届别、学历、学校、专业类、证书。画像保存在你自己的浏览器里，不长期留在服务器。
          </p>
        </div>
      </section>
      <section className="container" style={{ paddingTop: 36, paddingBottom: 72 }}>
        <ProfileForm groups={majorGroups()} />
      </section>
    </>
  );
}
