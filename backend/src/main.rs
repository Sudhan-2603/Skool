use axum::{
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::{Datelike, Utc};
use futures_util::TryStreamExt;
use mongodb::{
    bson::{doc, oid::ObjectId, Bson, DateTime, Document},
    options::ReturnDocument,
    Client, Database,
};
use serde_json::{json, Value};
use std::{collections::HashMap, env};
use tower_http::cors::CorsLayer;

mod actions;
mod auth;
mod records;
mod stats;

#[derive(Clone)]
struct App {
    db: Database,
    secret: String,
}
impl App {
    fn table(&self, name: &str) -> mongodb::Collection<Document> {
        self.db.collection(name)
    }
}

#[derive(Debug)]
struct Error(u16, &'static str);
const BAD: Error = Error(400, "Invalid request");
const DENIED: Error = Error(403, "Access denied");
const MISSING: Error = Error(404, "Document not found");
const INTERNAL: Error = Error(500, "Server error");
type Result<T> = std::result::Result<T, Error>;
type Params = HashMap<String, String>;

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (
            StatusCode::from_u16(self.0).unwrap(),
            Json(json!({"success":false,"message":self.1})),
        )
            .into_response()
    }
}
impl From<mongodb::error::Error> for Error {
    fn from(e: mongodb::error::Error) -> Self {
        if e.to_string().contains("E11000") {
            Error(409, "Duplicate record")
        } else {
            INTERNAL
        }
    }
}

fn string<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_default()
}
fn number(v: &Value) -> f64 {
    v.as_f64()
        .or_else(|| v.as_str()?.parse().ok())
        .unwrap_or_default()
}
fn required<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    v[key].as_str().filter(|s| !s.trim().is_empty()).ok_or(BAD)
}
fn id(s: &str) -> Bson {
    ObjectId::parse_str(s)
        .map(Bson::ObjectId)
        .unwrap_or_else(|_| Bson::String(s.into()))
}
fn by_id(s: &str) -> Document {
    doc! {"$or":[{"_id":id(s)},{"_id":s},{"id":s}]}
}

// Accept ordinary JSON only. Never interpret user input as MongoDB operators or extended BSON.
fn bson(v: &Value) -> Result<Bson> {
    Ok(match v {
        Value::Object(obj) => {
            let mut d = Document::new();
            for (k, val) in obj {
                if k.starts_with('$') || k.contains('.') || k.contains('\0') {
                    return Err(BAD);
                }
                d.insert(k, bson(val)?);
            }
            Bson::Document(d)
        }
        Value::Array(a) => Bson::Array(a.iter().map(bson).collect::<Result<_>>()?),
        Value::Number(n) => n
            .as_i64()
            .map(Bson::Int64)
            .unwrap_or_else(|| Bson::Double(number(v))),
        Value::String(s) => Bson::String(s.clone()),
        Value::Bool(b) => Bson::Boolean(*b),
        Value::Null => Bson::Null,
    })
}
fn document(v: &Value) -> Result<Document> {
    if let Bson::Document(d) = bson(v)? {
        Ok(d)
    } else {
        Err(BAD)
    }
}
fn public(b: Bson) -> Value {
    match b {
        Bson::ObjectId(i) => json!(i.to_hex()),
        Bson::DateTime(d) => json!(
            chrono::DateTime::from_timestamp_millis(d.timestamp_millis())
                .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
        ),
        Bson::Array(a) => Value::Array(a.into_iter().map(public).collect()),
        Bson::Document(d) => Value::Object(
            d.into_iter()
                .filter(|(k, _)| {
                    !matches!(
                        k.as_str(),
                        "password" | "passwordHash" | "resetToken" | "firebaseUid"
                    )
                })
                .map(|(k, v)| (k, public(v)))
                .collect(),
        ),
        b => b.into_relaxed_extjson(),
    }
}
fn view(d: Document) -> Value {
    public(Bson::Document(d))
}

fn router(app: App) -> Router {
    Router::new()
        .route(
            "/api/health",
            get(|| async { Json(json!({"status":"success","message":"API is running"})) }),
        )
        .route(
            "/api/auth/{action}",
            post(auth::session).get(auth::me).put(auth::update),
        )
        .route("/api/stats/overview", get(stats::overview))
        .route("/api/finance/summary", get(stats::finance))
        .route("/api/attendance/summary", get(stats::attendance))
        .route("/api/attendance/mark", post(actions::mark))
        .route("/api/results/bulk", post(actions::bulk))
        .route("/api/results/report/{student}/{exam}", get(stats::report))
        .route("/api/assignments/{id}/submit", post(actions::submit))
        .route("/uploads/{id}", get(actions::download))
        .route(
            "/api/{*path}",
            get(records::read)
                .post(records::write)
                .put(records::write)
                .patch(records::write)
                .delete(records::write),
        )
        .layer(DefaultBodyLimit::max(11 * 1024 * 1024))
        .layer(CorsLayer::permissive())
        .with_state(app)
}

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();
    let secret = env::var("JWT_SECRET").expect("Set JWT_SECRET");
    assert!(secret.len() >= 32, "JWT_SECRET needs at least 32 bytes");
    let client = Client::with_uri_str(env::var("MONGODB_URI").expect("Set MONGODB_URI"))
        .await
        .expect("Invalid MongoDB settings");
    let db = client
        .default_database()
        .unwrap_or_else(|| client.database("skool"));
    db.run_command(doc! {"ping":1})
        .await
        .expect("Cannot reach MongoDB");
    db.collection::<Document>("users")
        .create_index(
            mongodb::IndexModel::builder()
                .keys(doc! {"email":1})
                .options(
                    mongodb::options::IndexOptions::builder()
                        .unique(true)
                        .build(),
                )
                .build(),
        )
        .await
        .expect("Check unique users.email index");
    let port = env::var("PORT").unwrap_or_else(|_| "5000".into());
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}"))
        .await
        .unwrap();
    axum::serve(listener, router(App { db, secret }))
        .await
        .unwrap();
}
#[cfg(test)]
mod tests;
