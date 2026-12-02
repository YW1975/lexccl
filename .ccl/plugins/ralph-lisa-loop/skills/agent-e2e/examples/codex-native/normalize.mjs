// Normalize actual Codex exec --json completed items; never synthesize tool calls.
export function normalize(events, utterance) {
  const transcript = [{ source: 'user', text: utterance }];
  const toolTrace = [], toolResults = [], replies = [];
  for (const event of events) {
    if (event.type !== 'item.completed') continue;
    const item = event.item;
    if (item?.type === 'command_execution') {
      if (typeof item.command !== 'string' || typeof item.aggregated_output !== 'string') throw new Error('Unsupported Codex command event schema');
      const args = { command: item.command };
      toolTrace.push({ tool: 'command_execution', args });
      transcript.push({ source: 'tool-result', text: item.aggregated_output });
      toolResults.push({ call_id: item.id, tool: 'command_execution', args, result: item.aggregated_output, native_event: JSON.stringify(event) });
    } else if (item?.type === 'agent_message') replies.push(item.text);
    else if (['file_change', 'mcp_tool_call', 'web_search'].includes(item?.type)) {
      // These are real actions too: never hide a write/search/MCP call from a none policy.
      toolTrace.push({ tool: item.type, args: { ...item } });
    } else if (!['reasoning', 'todo_list'].includes(item?.type)) {
      throw new Error('Unsupported Codex completed item type: ' + item?.type);
    }
  }
  const finished = new Set(events.filter(e => e.type === 'item.completed').map(e => e.item?.id));
  if (events.some(e => e.type === 'item.started' && !['reasoning', 'agent_message', 'todo_list'].includes(e.item?.type) && !finished.has(e.item?.id))) throw new Error('Codex tool item did not complete');
  if (!events.some(e => e.type === 'turn.completed') || events.some(e => e.type === 'turn.failed' || e.type === 'error')) throw new Error('Codex did not complete the turn');
  return { observation: { reply: replies.at(-1) ?? '', transcript, toolTrace, routingEvents: [], guardEvents: [] }, toolResults };
}
