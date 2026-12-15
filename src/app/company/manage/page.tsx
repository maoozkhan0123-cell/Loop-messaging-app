import { redirect } from 'next/navigation'

export default function CompanyManagementPage() {
  redirect('/dashboard?tab=company-management')
}
