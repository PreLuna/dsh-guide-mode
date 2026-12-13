/** Classification is separate from both acceptance validity and the functional-failure budget. */
export function checkOutcome(result, { changed = false, empty = false, authorityChanged = false } = {}) {
  if (result.timedOut) return { outcome: 'timed-out', reason: '达到宿主实际生效的时限，检查未完成' }
  if (result.aborted || authorityChanged) return { outcome: 'cancelled', reason: authorityChanged ? '执行期间授权或完成标准已变化，结果需重新核查' : '检查已取消' }
  if (result.executionError || result.denied) return { outcome: 'execution-error', reason: result.denied ? '宿主权限或运行环境拒绝执行' : '宿主执行服务未能完成检查' }
  if (changed || result.truncated || result.signal || !Number.isInteger(result.exitCode) || result.exitCode === 0 && empty) {
    return { outcome: 'incomplete', reason: changed ? '检查期间工作区发生变化' : result.truncated ? '检查输出不完整' : '未取得完整、可核对的测试结果' }
  }
  return { outcome: result.exitCode === 0 ? 'passed' : 'failed', reason: result.exitCode === 0 ? '测试完整结束并通过' : '测试完整结束并报告失败' }
}
