import "./tourism-admin.css"

// Shown under the Payload admin login form: destination admins sign in on a separate page.
export default function DestinationAdminLoginLink() {
  return (
    <div className="destination-admin-login">
      <p>Managing a destination?</p>
      <a href="/manage/login" className="destination-admin-login__button">
        Destination admin login
      </a>
    </div>
  )
}
