# 根据已评审的 OpenAPI 子集生成客户端契约，避免手改产物和接口漂移。
require 'yaml'
require 'json'
spec=YAML.safe_load(File.read('docs/M0/01-openapi.yaml'))
schemas=spec.fetch('components').fetch('schemas')
def type_for(s)
  return "Models['#{s['$ref'].split('/').last}']" if s['$ref']
  return s['enum'].map(&:to_json).join('|') if s['enum']
  Array(s.fetch('type')).map do |t|
    case t
    when 'object'
      fields=s.fetch('properties').map do |name,field|
        name + (s['required'].include?(name) ? '' : '?') + ':' + type_for(field)
      end
      '{'+fields.join(';')+'}'
    when 'array'
      # 联合类型必须加括号，否则只有最后一项会成为数组。
      item = type_for(s['items'])
      item.include?('|') ? "(#{item})[]" : "#{item}[]"
    when 'integer' then 'number'
    when 'boolean','null','string' then t
    else raise t
    end
  end.join('|')
end
routes={}
spec['paths'].each do |path,operations|
  operations.each do |verb,op|
    success=op['responses'].keys.find{|code|code.start_with?('2')}
    schema=op['responses'][success]['content']['application/json']['schema']['$ref'].split('/').last
    routes[op['operationId']]={path:path,method:verb.upcase,status:success.to_i,schema:schema}
  end
end
text="// 由 ruby scripts/contract.rb 生成，修改接口定义后重新生成。\nexport type Models = {\n"
schemas.each{|name,s|text+="  #{name}: #{type_for(s)}\n"}
text+="}\nexport const routes = #{JSON.pretty_generate(routes)} as const\n"
text+="export const schemas = #{JSON.pretty_generate(schemas)} as const\n"
target='src/data/contract.ts'
if ARGV.include?('--check')
  abort 'OpenAPI bindings out of date' unless File.read(target)==text
else
  File.write(target,text)
end
