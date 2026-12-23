// macOS Foundation experiment. Accepts no files or external archives.
import Foundation

@objc(NewsModel)
final class OldNews: NSObject, NSCoding {
    let key: String
    init(_ key: String) { self.key = key }
    required init?(coder: NSCoder) { return nil }
    func encode(with coder: NSCoder) {
        coder.encode("n1" as NSString, forKey: key)
        coder.encode("synthetic" as NSString, forKey: "title")
    }
}

@objc(WallPaperModel)
final class OldPhoto: NSObject, NSCoding {
    func encode(with coder: NSCoder) {
        coder.encode("p1" as NSString, forKey: "Id")
        coder.encode("placeholder" as NSString, forKey: "thumb")
    }
    override init() { super.init() }
    required init?(coder: NSCoder) { return nil }
}

func field(_ coder: NSCoder, _ name: String) -> String? {
    let key = coder.containsValue(forKey: name) ? name : "_" + name
    guard coder.containsValue(forKey: key) else { return nil }
    return coder.decodeObject(of: NSString.self, forKey: key) as String?
}

final class NewsDTO: NSObject, NSSecureCoding {
    static var supportsSecureCoding: Bool { true }
    let id: String?
    required init?(coder: NSCoder) {
        id = field(coder, "title") == nil ? nil : field(coder, "newsId")
    }
    func encode(with coder: NSCoder) { preconditionFailure("read only") }
}

final class PhotoDTO: NSObject, NSSecureCoding {
    static var supportsSecureCoding: Bool { true }
    let id: String?
    required init?(coder: NSCoder) {
        id = field(coder, "thumb") == nil ? nil : field(coder, "Id")
    }
    func encode(with coder: NSCoder) { preconditionFailure("read only") }
}

func archive(_ items: [Any]) throws -> Data {
    try NSKeyedArchiver.archivedData(withRootObject: items, requiringSecureCoding: false)
}

func scan(_ data: Data?) -> [String]? {
    guard let data, !data.isEmpty, data.count <= 4 * 1024 * 1024,
          let decoder = try? NSKeyedUnarchiver(forReadingFrom: data) else { return nil }
    decoder.decodingFailurePolicy = .setErrorAndReturn
    decoder.requiresSecureCoding = true
    decoder.setClass(NewsDTO.self, forClassName: "NewsModel")
    decoder.setClass(PhotoDTO.self, forClassName: "WallPaperModel")
    let classes: [AnyClass] = [NSArray.self, NSString.self, NewsDTO.self, PhotoDTO.self]
    guard let rows = decoder.decodeObject(of: classes, forKey: NSKeyedArchiveRootObjectKey) as? [Any],
          rows.count <= 2000 else { return nil }
    decoder.finishDecoding()
    guard decoder.error == nil else { return nil }
    return rows.map { row in
        if let id = (row as? NewsDTO)?.id { return "articles:" + id }
        if let id = (row as? PhotoDTO)?.id { return "photos:" + id }
        return "isolated"
    }
}

let photos = try archive([OldPhoto()])
let news = try archive([OldNews("newsId")])
let mixed = try archive([OldPhoto(), OldNews("_newsId"), OldNews("wrongKey")])
let empty = try archive([])
let excessive = try archive(Array(repeating: OldPhoto(), count: 2001))
precondition(scan(photos) == ["photos:p1"] && scan(news) == ["articles:n1"])
precondition(scan(nil) == nil)
precondition(scan(mixed) == ["photos:p1", "articles:n1", "isolated"])
precondition(Set((scan(news) ?? []) + (scan(news) ?? [])).count == 1)
precondition(scan(Data(photos.prefix(8))) == nil)
precondition(scan(Data(count: 4194305)) == nil && scan(excessive) == nil)
precondition(scan(empty) == [] && scan(Data()) == nil)
print("Foundation PASS: normal, absent, mixed, duplicate, truncated, oversized, empty")
