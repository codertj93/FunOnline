// 由 ruby scripts/contract.rb 生成，修改接口定义后重新生成。
export type Models = {
  Id: string
  Rights: {display:boolean;save:boolean;stream:boolean;background:boolean;expiresAt:string;region:string[]}
  Image: {url:string;width:number;height:number;alt:string}
  Config: {revision:string;serverTime:string;expiresAt:string;region:string;minBuild:number;categories:{id:Models['Id'];title:string}[];channels:{id:Models['Id'];title:string}[];genres:{id:Models['Id'];title:string}[];features:{wallpapers:boolean;articles:boolean;music:boolean;save:boolean;background:boolean;feedback:boolean}}
  Wallpaper: {id:Models['Id'];title:string;sourceName:string;credit:string;updatedAt:string;rights:Models['Rights'];removed:false;thumb:Models['Image'];preview:Models['Image'];categoryIds:Models['Id'][]}
  Article: {id:Models['Id'];title:string;sourceName:string;credit:string;updatedAt:string;rights:Models['Rights'];removed:false;summary:string|null;canonicalUrl:string;publishedAt:string;channelIds:Models['Id'][]}
  Playlist: {id:Models['Id'];title:string;sourceName:string;credit:string;updatedAt:string;rights:Models['Rights'];removed:false;cover:Models['Image'];trackCount:number;revision:string}
  Track: {id:Models['Id'];title:string;sourceName:string;credit:string;updatedAt:string;rights:Models['Rights'];removed:false;artist:string;durationMs:number;artwork:Models['Image'];playable:boolean}
  Issue: {operationId:string;region:string}
  Download: {id:Models['Id'];rights:Models['Rights'];url:string;expiresAt:string;mime:"image/jpeg"|"image/png"|"image/webp";maxBytes:number}
  Playback: {id:Models['Id'];rights:Models['Rights'];url:string;expiresAt:string;allowBackground:boolean;durationMs:number}
  Batch: {region:string;items:({kind:"photos"|"articles"|"tracks"|"playlists";id:Models['Id']})[]}
  Results: {items:({kind:"photos"|"articles"|"tracks"|"playlists";id:Models['Id'];status:"available"|"restricted"|"removed"|"unknown";rights:Models['Rights']})[]}
  Feedback: {body:string;email?:string;versionInfo?:{consent:true;version:string;build:number;platform:"ios"|"android"}}
  Ticket: {ticketId:Models['Id']}
  Error: {code:string;requestId:string;retryable:boolean;retryAfter:number|null}
  WallpaperPage: {items:Models['Wallpaper'][];nextCursor:string|null;revision:string}
  ArticlePage: {items:Models['Article'][];nextCursor:string|null;revision:string}
  PlaylistPage: {items:Models['Playlist'][];nextCursor:string|null;revision:string}
  TrackPage: {items:Models['Track'][];nextCursor:string|null;revision:string}
}
export const routes = {
  "config": {
    "path": "/v1/config",
    "method": "GET",
    "status": 200,
    "schema": "Config"
  },
  "wallpapers": {
    "path": "/v1/wallpapers",
    "method": "GET",
    "status": 200,
    "schema": "WallpaperPage"
  },
  "getWallpaper": {
    "path": "/v1/wallpapers/{id}",
    "method": "GET",
    "status": 200,
    "schema": "Wallpaper"
  },
  "getArticle": {
    "path": "/v1/articles/{id}",
    "method": "GET",
    "status": 200,
    "schema": "Article"
  },
  "download": {
    "path": "/v1/wallpapers/{id}/download",
    "method": "POST",
    "status": 200,
    "schema": "Download"
  },
  "articles": {
    "path": "/v1/articles",
    "method": "GET",
    "status": 200,
    "schema": "ArticlePage"
  },
  "playlists": {
    "path": "/v1/playlists",
    "method": "GET",
    "status": 200,
    "schema": "PlaylistPage"
  },
  "tracks": {
    "path": "/v1/playlists/{id}/tracks",
    "method": "GET",
    "status": 200,
    "schema": "TrackPage"
  },
  "playback": {
    "path": "/v1/tracks/{id}/playback",
    "method": "POST",
    "status": 200,
    "schema": "Playback"
  },
  "availability": {
    "path": "/v1/availability",
    "method": "POST",
    "status": 200,
    "schema": "Results"
  },
  "feedback": {
    "path": "/v1/feedback",
    "method": "POST",
    "status": 201,
    "schema": "Ticket"
  }
} as const
export const schemas = {
  "Id": {
    "type": "string",
    "minLength": 1,
    "pattern": "^[A-Za-z0-9_-]{1,96}$",
    "description": "网关按 (kind,source,externalId) 永久唯一映射，跨页跨修订不变，永不复用。冒号保留给本机隔离空间。"
  },
  "Rights": {
    "type": "object",
    "required": [
      "display",
      "save",
      "stream",
      "background",
      "expiresAt",
      "region"
    ],
    "properties": {
      "display": {
        "type": "boolean"
      },
      "save": {
        "type": "boolean"
      },
      "stream": {
        "type": "boolean"
      },
      "background": {
        "type": "boolean"
      },
      "expiresAt": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "region": {
        "type": "array",
        "items": {
          "type": "string",
          "minLength": 1,
          "pattern": "^[A-Z]{2}$"
        },
        "uniqueItems": true,
        "description": "ISO 3166-1 alpha-2 许可集合，空集全禁。"
      }
    },
    "additionalProperties": false
  },
  "Image": {
    "type": "object",
    "required": [
      "url",
      "width",
      "height",
      "alt"
    ],
    "properties": {
      "url": {
        "type": "string",
        "minLength": 1,
        "format": "uri",
        "pattern": "^https://"
      },
      "width": {
        "type": "integer",
        "minimum": 1
      },
      "height": {
        "type": "integer",
        "minimum": 1
      },
      "alt": {
        "type": "string",
        "minLength": 1
      }
    },
    "additionalProperties": false
  },
  "Config": {
    "type": "object",
    "required": [
      "revision",
      "serverTime",
      "expiresAt",
      "region",
      "minBuild",
      "categories",
      "channels",
      "genres",
      "features"
    ],
    "properties": {
      "revision": {
        "type": "string",
        "minLength": 1,
        "maxLength": 128
      },
      "serverTime": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "expiresAt": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "region": {
        "type": "string",
        "minLength": 1,
        "pattern": "^[A-Z]{2}$"
      },
      "minBuild": {
        "type": "integer",
        "minimum": 1
      },
      "categories": {
        "type": "array",
        "items": {
          "type": "object",
          "required": [
            "id",
            "title"
          ],
          "properties": {
            "id": {
              "$ref": "#/components/schemas/Id"
            },
            "title": {
              "type": "string",
              "minLength": 1
            }
          },
          "additionalProperties": false
        }
      },
      "channels": {
        "type": "array",
        "items": {
          "type": "object",
          "required": [
            "id",
            "title"
          ],
          "properties": {
            "id": {
              "$ref": "#/components/schemas/Id"
            },
            "title": {
              "type": "string",
              "minLength": 1
            }
          },
          "additionalProperties": false
        }
      },
      "genres": {
        "type": "array",
        "items": {
          "type": "object",
          "required": [
            "id",
            "title"
          ],
          "properties": {
            "id": {
              "$ref": "#/components/schemas/Id"
            },
            "title": {
              "type": "string",
              "minLength": 1
            }
          },
          "additionalProperties": false
        }
      },
      "features": {
        "type": "object",
        "required": [
          "wallpapers",
          "articles",
          "music",
          "save",
          "background",
          "feedback"
        ],
        "properties": {
          "wallpapers": {
            "type": "boolean"
          },
          "articles": {
            "type": "boolean"
          },
          "music": {
            "type": "boolean"
          },
          "save": {
            "type": "boolean"
          },
          "background": {
            "type": "boolean"
          },
          "feedback": {
            "type": "boolean"
          }
        },
        "additionalProperties": false
      }
    },
    "additionalProperties": false
  },
  "Wallpaper": {
    "type": "object",
    "required": [
      "id",
      "title",
      "sourceName",
      "credit",
      "updatedAt",
      "rights",
      "removed",
      "thumb",
      "preview",
      "categoryIds"
    ],
    "properties": {
      "id": {
        "$ref": "#/components/schemas/Id"
      },
      "title": {
        "type": "string",
        "minLength": 1
      },
      "sourceName": {
        "type": "string",
        "minLength": 1
      },
      "credit": {
        "type": "string",
        "minLength": 1
      },
      "updatedAt": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "rights": {
        "$ref": "#/components/schemas/Rights"
      },
      "removed": {
        "type": "boolean",
        "enum": [
          false
        ]
      },
      "thumb": {
        "$ref": "#/components/schemas/Image"
      },
      "preview": {
        "$ref": "#/components/schemas/Image"
      },
      "categoryIds": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/Id"
        }
      }
    },
    "additionalProperties": false
  },
  "Article": {
    "type": "object",
    "required": [
      "id",
      "title",
      "sourceName",
      "credit",
      "updatedAt",
      "rights",
      "removed",
      "summary",
      "canonicalUrl",
      "publishedAt",
      "channelIds"
    ],
    "properties": {
      "id": {
        "$ref": "#/components/schemas/Id"
      },
      "title": {
        "type": "string",
        "minLength": 1
      },
      "sourceName": {
        "type": "string",
        "minLength": 1
      },
      "credit": {
        "type": "string",
        "minLength": 1
      },
      "updatedAt": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "rights": {
        "$ref": "#/components/schemas/Rights"
      },
      "removed": {
        "type": "boolean",
        "enum": [
          false
        ]
      },
      "summary": {
        "type": [
          "string",
          "null"
        ],
        "maxLength": 2000,
        "description": "null 或空串隐藏摘要，不抓取原文补齐。"
      },
      "canonicalUrl": {
        "type": "string",
        "minLength": 1,
        "format": "uri",
        "pattern": "^https://"
      },
      "publishedAt": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "channelIds": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/Id"
        }
      }
    },
    "additionalProperties": false
  },
  "Playlist": {
    "type": "object",
    "required": [
      "id",
      "title",
      "sourceName",
      "credit",
      "updatedAt",
      "rights",
      "removed",
      "cover",
      "trackCount",
      "revision"
    ],
    "properties": {
      "id": {
        "$ref": "#/components/schemas/Id"
      },
      "title": {
        "type": "string",
        "minLength": 1
      },
      "sourceName": {
        "type": "string",
        "minLength": 1
      },
      "credit": {
        "type": "string",
        "minLength": 1
      },
      "updatedAt": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "rights": {
        "$ref": "#/components/schemas/Rights"
      },
      "removed": {
        "type": "boolean",
        "enum": [
          false
        ]
      },
      "cover": {
        "$ref": "#/components/schemas/Image"
      },
      "trackCount": {
        "type": "integer",
        "minimum": 0
      },
      "revision": {
        "type": "string",
        "minLength": 1,
        "maxLength": 128
      }
    },
    "additionalProperties": false
  },
  "Track": {
    "type": "object",
    "required": [
      "id",
      "title",
      "sourceName",
      "credit",
      "updatedAt",
      "rights",
      "removed",
      "artist",
      "durationMs",
      "artwork",
      "playable"
    ],
    "properties": {
      "id": {
        "$ref": "#/components/schemas/Id"
      },
      "title": {
        "type": "string",
        "minLength": 1
      },
      "sourceName": {
        "type": "string",
        "minLength": 1
      },
      "credit": {
        "type": "string",
        "minLength": 1
      },
      "updatedAt": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "rights": {
        "$ref": "#/components/schemas/Rights"
      },
      "removed": {
        "type": "boolean",
        "enum": [
          false
        ]
      },
      "artist": {
        "type": "string",
        "minLength": 1
      },
      "durationMs": {
        "type": "integer",
        "minimum": 1
      },
      "artwork": {
        "$ref": "#/components/schemas/Image"
      },
      "playable": {
        "type": "boolean"
      }
    },
    "additionalProperties": false
  },
  "Issue": {
    "type": "object",
    "required": [
      "operationId",
      "region"
    ],
    "properties": {
      "operationId": {
        "type": "string",
        "minLength": 1,
        "format": "uuid"
      },
      "region": {
        "type": "string",
        "minLength": 1,
        "pattern": "^[A-Z]{2}$"
      }
    },
    "additionalProperties": false
  },
  "Download": {
    "type": "object",
    "required": [
      "id",
      "rights",
      "url",
      "expiresAt",
      "mime",
      "maxBytes"
    ],
    "properties": {
      "id": {
        "$ref": "#/components/schemas/Id"
      },
      "rights": {
        "$ref": "#/components/schemas/Rights"
      },
      "url": {
        "type": "string",
        "minLength": 1,
        "format": "uri",
        "pattern": "^https://"
      },
      "expiresAt": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "mime": {
        "type": "string",
        "enum": [
          "image/jpeg",
          "image/png",
          "image/webp"
        ]
      },
      "maxBytes": {
        "type": "integer",
        "minimum": 1,
        "maximum": 26214400
      }
    },
    "additionalProperties": false
  },
  "Playback": {
    "type": "object",
    "required": [
      "id",
      "rights",
      "url",
      "expiresAt",
      "allowBackground",
      "durationMs"
    ],
    "properties": {
      "id": {
        "$ref": "#/components/schemas/Id"
      },
      "rights": {
        "$ref": "#/components/schemas/Rights"
      },
      "url": {
        "type": "string",
        "minLength": 1,
        "format": "uri",
        "pattern": "^https://"
      },
      "expiresAt": {
        "type": "string",
        "minLength": 1,
        "format": "date-time",
        "pattern": "Z$"
      },
      "allowBackground": {
        "type": "boolean"
      },
      "durationMs": {
        "type": "integer",
        "minimum": 1
      }
    },
    "additionalProperties": false
  },
  "Batch": {
    "type": "object",
    "required": [
      "region",
      "items"
    ],
    "properties": {
      "region": {
        "type": "string",
        "minLength": 1,
        "pattern": "^[A-Z]{2}$"
      },
      "items": {
        "type": "array",
        "items": {
          "type": "object",
          "required": [
            "kind",
            "id"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "enum": [
                "photos",
                "articles",
                "tracks",
                "playlists"
              ]
            },
            "id": {
              "$ref": "#/components/schemas/Id"
            }
          },
          "additionalProperties": false
        },
        "minItems": 1,
        "maxItems": 50,
        "uniqueItems": true
      }
    },
    "additionalProperties": false
  },
  "Results": {
    "type": "object",
    "required": [
      "items"
    ],
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "type": "object",
          "required": [
            "kind",
            "id",
            "status",
            "rights"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "enum": [
                "photos",
                "articles",
                "tracks",
                "playlists"
              ]
            },
            "id": {
              "$ref": "#/components/schemas/Id"
            },
            "status": {
              "type": "string",
              "enum": [
                "available",
                "restricted",
                "removed",
                "unknown"
              ]
            },
            "rights": {
              "$ref": "#/components/schemas/Rights"
            }
          },
          "additionalProperties": false
        },
        "minItems": 1,
        "maxItems": 50
      }
    },
    "additionalProperties": false
  },
  "Feedback": {
    "type": "object",
    "required": [
      "body"
    ],
    "properties": {
      "body": {
        "type": "string",
        "minLength": 10,
        "maxLength": 500,
        "pattern": "\\S"
      },
      "email": {
        "type": "string",
        "minLength": 1,
        "format": "email",
        "maxLength": 254
      },
      "versionInfo": {
        "type": "object",
        "required": [
          "consent",
          "version",
          "build",
          "platform"
        ],
        "properties": {
          "consent": {
            "type": "boolean",
            "enum": [
              true
            ]
          },
          "version": {
            "type": "string",
            "minLength": 1
          },
          "build": {
            "type": "integer",
            "minimum": 1
          },
          "platform": {
            "type": "string",
            "enum": [
              "ios",
              "android"
            ]
          }
        },
        "additionalProperties": false
      }
    },
    "additionalProperties": false
  },
  "Ticket": {
    "type": "object",
    "required": [
      "ticketId"
    ],
    "properties": {
      "ticketId": {
        "$ref": "#/components/schemas/Id"
      }
    },
    "additionalProperties": false
  },
  "Error": {
    "type": "object",
    "required": [
      "code",
      "requestId",
      "retryable",
      "retryAfter"
    ],
    "properties": {
      "code": {
        "type": "string",
        "minLength": 1,
        "pattern": "^[A-Z][A-Z0-9_]*$"
      },
      "requestId": {
        "type": "string",
        "minLength": 1
      },
      "retryable": {
        "type": "boolean"
      },
      "retryAfter": {
        "type": [
          "integer",
          "null"
        ],
        "minimum": 0,
        "description": "等待秒数，无指示为 null。429 必须为整数并等于 Retry-After。"
      }
    },
    "additionalProperties": false
  },
  "WallpaperPage": {
    "type": "object",
    "required": [
      "items",
      "nextCursor",
      "revision"
    ],
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/Wallpaper"
        },
        "maxItems": 50
      },
      "nextCursor": {
        "type": [
          "string",
          "null"
        ],
        "minLength": 1
      },
      "revision": {
        "type": "string",
        "minLength": 1,
        "maxLength": 128
      }
    },
    "additionalProperties": false
  },
  "ArticlePage": {
    "type": "object",
    "required": [
      "items",
      "nextCursor",
      "revision"
    ],
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/Article"
        },
        "maxItems": 50
      },
      "nextCursor": {
        "type": [
          "string",
          "null"
        ],
        "minLength": 1
      },
      "revision": {
        "type": "string",
        "minLength": 1,
        "maxLength": 128
      }
    },
    "additionalProperties": false
  },
  "PlaylistPage": {
    "type": "object",
    "required": [
      "items",
      "nextCursor",
      "revision"
    ],
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/Playlist"
        },
        "maxItems": 50
      },
      "nextCursor": {
        "type": [
          "string",
          "null"
        ],
        "minLength": 1
      },
      "revision": {
        "type": "string",
        "minLength": 1,
        "maxLength": 128
      }
    },
    "additionalProperties": false
  },
  "TrackPage": {
    "type": "object",
    "required": [
      "items",
      "nextCursor",
      "revision"
    ],
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/Track"
        },
        "maxItems": 50
      },
      "nextCursor": {
        "type": [
          "string",
          "null"
        ],
        "minLength": 1
      },
      "revision": {
        "type": "string",
        "minLength": 1,
        "maxLength": 128
      }
    },
    "additionalProperties": false
  }
} as const
