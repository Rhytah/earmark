/** What a policy is called wherever money is set aside for it. */
export function policyName(policy) {
  const insurer = String(policy?.insurer || '').trim() || 'Policy'
  const number = String(policy?.policy_number || '').trim()
  return number ? `${insurer} ${number}` : insurer
}
