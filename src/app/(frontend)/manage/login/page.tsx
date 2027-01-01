import { redirect } from "next/navigation"
import LoginForm from "@/components/manage/LoginForm"
import { getManageUser } from "@/lib/app-auth"

export default async function ManageLoginPage() {
  if (await getManageUser()) redirect("/manage")
  return (
    <div className="login-layout">
      <div className="login-editorial">
        <span className="eyebrow">Destination administrators</span>
        <h1>
          Keep your destination <em>accurate.</em>
        </h1>
        <p>
          Update visitor information and photography for the destinations you look after. Every change is reviewed by the Main Administrator
          before it appears on the public website.
        </p>
      </div>
      <LoginForm />
    </div>
  )
}
