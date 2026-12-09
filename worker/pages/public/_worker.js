export default {
  fetch(request, env) {
    if (new URL(request.url).pathname !== '/game') {
      return new Response('Not found', { status: 404 })
    }
    return env.GENESIS_API.fetch(request)
  }
}
