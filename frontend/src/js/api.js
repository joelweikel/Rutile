export async function studioApi(path, options) {
  const response = await fetch(path, options);
  const value = await response.json();
  if (!response.ok) {
    const detail = Array.isArray(value.detail) ? value.detail.map(item => `${item.loc.at(-1)}: ${item.msg}`).join(' · ') : value.detail;
    throw new Error(detail || 'The server could not complete the request.');
  }
  return value;
}

export function studioPost(path, body, options = {}) {
  return studioApi(path, {...options, method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
}
