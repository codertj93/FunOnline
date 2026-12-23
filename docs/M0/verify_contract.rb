# Offline contract invariants. Does not replace a full OpenAPI validator.
require 'yaml'
require 'json'
doc = YAML.safe_load(File.read(File.join(__dir__, '01-openapi.yaml')))
examples = JSON.parse(File.read(File.join(__dir__, '01-examples.json')))
raise 'Unexpected API version or authentication' unless doc['openapi'].start_with?('3.1.') && doc['security'] == []
paths = doc.fetch('paths')
get = %w[config wallpapers wallpapers/{id} articles articles/{id} playlists playlists/{id}/tracks]
post = %w[wallpapers/{id}/download tracks/{id}/playback availability feedback]
raise 'Unexpected route count' unless paths.size == get.size + post.size
(get + post).each do |path|
  method = post.include?(path) ? 'post' : 'get'
  op = paths.fetch('/v1/' + path).fetch(method)
  %w[429 503 default].each { |key| op.fetch('responses').fetch(key) }
  if method == 'post' && path != 'availability'
    raise path unless op.fetch('parameters').any? { |p| p['name'] == 'Idempotency-Key' && p['required'] && p['in'] == 'header' }
  end
end
refs = JSON.generate(doc).scan(/"\$ref":"([^"]+)"/).flatten
refs.each do |ref|
  raise ref unless ref.start_with?('#/components/')
  ref.split('/').drop(1).reduce(doc) { |node, key| node.fetch(key) }
end
schemas = doc.fetch('components').fetch('schemas')
%w[display save stream background expiresAt region].each { |k| raise k unless schemas['Rights']['required'].include?(k) }
cases = examples.fetch('cases')
cases.each do |c|
  schema = schemas.fetch(c.fetch('schema'))
  body = c.fetch('body')
  raise c['name'] unless (schema.fetch('required') - body.keys).empty?
  raise c['name'] unless (body.keys - schema.fetch('properties').keys).empty?
  raise c['name'] if c['status'] == 429 && c.dig('headers','Retry-After') != body['retryAfter'].to_s
end
raise 'Missing cases' unless [403,410,429].all? { |status| cases.any? { |c| c['status'] == status } }
puts "Contract PASS: #{paths.size} paths, #{refs.size} references, #{cases.size} fixtures"
