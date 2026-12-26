/**
 * Common columns for cloud, identity, container and Kubernetes audit records: what, who, from where, on what, with which
 * result. The original fields stay beside them, because a summary always leaves something out.
 */
const last = value => String(value ?? '').split('/').filter(Boolean).pop() ?? ''
const text = value => value === null || value === undefined ? '' : typeof value === 'object' ? value.value ?? value.localizedValue ?? JSON.stringify(value) : String(value)
const UPN = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn'

function awsActor(identity) {
  const issuer = identity.sessionContext?.sessionIssuer?.userName
  if (identity.type === 'Root') return 'root'
  if (identity.type === 'AssumedRole' && issuer) return `${issuer}/${last(identity.arn)}`
  return identity.userName ?? identity.invokedBy ?? (last(identity.arn) || identity.principalId || identity.type || '')
}
function awsTarget({ requestParameters: request, responseElements: response, resources }) {
  const item = request ?? {}
  if (item.bucketName) return item.key ? `${item.bucketName}/${item.key}` : item.bucketName
  const subject = item.userName ?? item.roleName ?? item.groupName ?? response?.accessKey?.userName ?? response?.user?.userName
  if (item.policyArn || item.policyName) return `${subject ?? ''} (policy ${last(item.policyArn) || item.policyName})`.trim()
  return text(subject ?? (item.roleArn ? last(item.roleArn) : null) ?? item.name ?? item.trailName ?? item.instanceId ?? item.groupId ?? item.secretId ?? item.snapshotId ?? item.keyId ?? last(resources?.[0]?.ARN))
}

/** `{ log, action, actor, source, target, result }`, or null when the record is not a known audit record. */
export function auditFields(value) {
  if (value === null || typeof value !== 'object') return null
  if (value.eventSource && value.eventName && value.userIdentity) {
    return { log: 'AWS CloudTrail', action: `${String(value.eventSource).split('.')[0]}:${value.eventName}`, actor: awsActor(value.userIdentity), source: text(value.sourceIPAddress), target: awsTarget(value), result: text(value.errorCode ?? value.responseElements?.ConsoleLogin ?? 'Success') }
  }
  if (value.protoPayload?.methodName) {
    const call = value.protoPayload
    return { log: 'Google Cloud audit log', action: text(call.methodName), actor: text(call.authenticationInfo?.principalEmail), source: text(call.requestMetadata?.callerIp), target: text(call.resourceName), result: call.status?.code ? `Error ${call.status.code}` : 'Success' }
  }
  if (value.verb && value.auditID && value.user) {
    const target = value.objectRef ?? {}
    return { log: 'Kubernetes audit log', action: `${value.verb} ${target.resource ?? text(value.requestURI)}${target.subresource ? `/${target.subresource}` : ''}`, actor: text(value.user.username), source: text(value.sourceIPs?.[0]), target: [target.namespace, target.name].filter(Boolean).join('/'), result: text(value.responseStatus?.code) }
  }
  if (value.userPrincipalName && value.createdDateTime) {
    const code = value.status?.errorCode
    return { log: 'Entra sign-in log', action: 'Sign-in', actor: text(value.userPrincipalName), source: text(value.ipAddress), target: text(value.appDisplayName), result: code ? `Error ${code}` : 'Success' }
  }
  if (value.operationName && (value.resourceId || value.caller)) {
    return { log: 'Azure activity log', action: text(value.operationName), actor: text(value.caller ?? value.identity?.claims?.[UPN] ?? value.identity?.claims?.name), source: text(value.callerIpAddress ?? value.httpRequest?.clientIpAddress), target: last(text(value.resourceId)), result: text(value.resultType ?? value.status) }
  }
  if (value.Type && value.Action && value.Actor) {
    return { log: 'Docker events', action: `${value.Type} ${value.Action}`, actor: '', source: '', target: text(value.Actor.Attributes?.name ?? value.Actor.ID), result: value.Actor.Attributes?.exitCode === undefined ? '' : `exit ${value.Actor.Attributes.exitCode}` }
  }
  return null
}
export const auditText = ({ actor, action, target, result, source }) => [actor, action, target && `on ${target}`, source && `from ${source}`, result && `(${result})`].filter(Boolean).join(' ')
