// The only conclusions a diagnosis may reach, each with the fixed step a person can choose to take.
export const causes=['receiver-unreachable','receiver-throttling','receiver-rejected','ownership-lapsed','outcome-uncertain','insufficient-evidence'] as const
export type Cause=typeof causes[number]
export const suggestions:Record<Cause,string>={
 'receiver-unreachable':'Check that the receiver is running and that its DNS and certificate are valid, then replay the delivery.',
 'receiver-throttling':'Raise the receiver limit or the attempt count, then replay the delivery.',
 'receiver-rejected':'Compare the receiver’s signature check, path and expected format with this delivery, fix the receiver, then replay it.',
 'ownership-lapsed':'Restore the ownership record or file, verify the destination again, then replay the delivery.',
 'outcome-uncertain':'Look up the Idempotency-Key in the receiver’s records before replaying, because it may have processed the event.',
 'insufficient-evidence':'Review the attempts and the receiver’s logs before deciding.'
}
