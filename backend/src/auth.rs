use super::*;
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
const INVALID: Error = Error(401, "Invalid credentials");
#[derive(Serialize, Deserialize)]
struct Claims {
    id: String,
    email: String,
    role: String,
    exp: i64,
}

pub struct User {
    pub uid: Bson,
    pub role: String,
    pub profile: Value,
    pub password: String,
}
impl User {
    pub fn allow(&self, roles: &[&str]) -> Result<()> {
        if self.role == "admin" || roles.contains(&self.role.as_str()) {
            Ok(())
        } else {
            Err(DENIED)
        }
    }
    pub async fn student(&self, app: &App) -> Result<Document> {
        app.table("students").find_one(doc!{"$or":[{"user":self.uid.clone()},{"user":string(&self.profile,"_id")}]}).await?.ok_or(DENIED)
    }
}
pub async fn current(app: &App, h: &HeaderMap) -> Result<User> {
    let token = h
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .ok_or(INVALID)?;
    let claims = decode::<Claims>(
        token,
        &DecodingKey::from_secret(app.secret.as_bytes()),
        &Validation::default(),
    )
    .map_err(|_| INVALID)?
    .claims;
    let d = app
        .table("users")
        .find_one(doc! {"_id":id(&claims.id),"isActive":{"$ne":false}})
        .await?
        .ok_or(INVALID)?;
    let password = d.get_str("password").unwrap_or_default().to_owned();
    let role = d.get_str("role").unwrap_or("student").to_owned();
    Ok(User {
        uid: id(&claims.id),
        role,
        profile: view(d),
        password,
    })
}
async fn hash(s: &str) -> Result<String> {
    if !(6..=72).contains(&s.len()) {
        return Err(Error(400, "Password must be 6 to 72 bytes"));
    }
    let s = s.to_owned();
    tokio::task::spawn_blocking(move || bcrypt::hash(s, 12))
        .await
        .map_err(|_| INTERNAL)?
        .map_err(|_| INTERNAL)
}
async fn verify(s: &str, hash: &str) -> Result<()> {
    let (s, h) = (s.to_owned(), hash.to_owned());
    if tokio::task::spawn_blocking(move || bcrypt::verify(s, &h).unwrap_or(false))
        .await
        .map_err(|_| INTERNAL)?
    {
        Ok(())
    } else {
        Err(INVALID)
    }
}
pub async fn create_user(app: &App, v: &Value, role: &str) -> Result<Document> {
    let email = required(v, "email")?.trim().to_lowercase();
    if !email.contains('@') {
        return Err(BAD);
    }
    let password = hash(required(v, "password")?).await?;
    let mut d = doc! {"_id":ObjectId::new(),"email":email,"role":role,"password":password,"isActive":true,"createdAt":DateTime::now()};
    for k in ["name", "phone", "avatar"] {
        if let Some(s) = v[k].as_str() {
            d.insert(k, s);
        }
    }
    app.table("users").insert_one(&d).await?;
    Ok(d)
}
async fn firebase(app: &App, body: &Value) -> Result<Document> {
    let key = env::var("FIREBASE_WEB_API_KEY")
        .map_err(|_| Error(503, "Firebase sign-in is not configured"))?;
    let result: Value = reqwest::Client::new()
        .post("https://identitytoolkit.googleapis.com/v1/accounts:lookup")
        .query(&[("key", key)])
        .json(&json!({"idToken":required(body,"idToken")?}))
        .send()
        .await
        .map_err(|_| INTERNAL)?
        .error_for_status()
        .map_err(|_| INVALID)?
        .json()
        .await
        .map_err(|_| INTERNAL)?;
    let u = &result["users"][0];
    if u["emailVerified"] != true || u["disabled"] == true {
        return Err(INVALID);
    }
    let email = required(u, "email")?.to_lowercase();
    let uid = required(u, "localId")?;
    let users = app.table("users");
    // Link only after Firebase has verified ownership of the email.
    users.find_one_and_update(doc!{"email":email,"$or":[{"firebaseUid":uid},{"firebaseUid":null}]},
        doc!{"$set":{"firebaseUid":uid},"$setOnInsert":{"name":string(u,"displayName"),"role":"student","createdAt":DateTime::now()}})
        .upsert(true).return_document(ReturnDocument::After).await?.ok_or(INVALID)
}
pub async fn session(
    State(app): State<App>,
    Path(action): Path<String>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    let mut status = StatusCode::OK;
    let d = match action.as_str() {
        "register" => {
            if !matches!(string(&v, "role"), "" | "student" | "user")
                || string(&v, "email").to_lowercase().contains("admin")
            {
                return Err(DENIED);
            }
            status = StatusCode::CREATED;
            create_user(&app, &v, "student").await?
        }
        "login" => {
            let email = required(&v, "email")?.trim().to_lowercase();
            let d = app
                .table("users")
                .find_one(doc! {"email":email})
                .await?
                .ok_or(INVALID)?;
            verify(
                required(&v, "password")?,
                d.get_str("password").map_err(|_| INVALID)?,
            )
            .await?;
            d
        }
        "firebase" => firebase(&app, &v).await?,
        _ => return Err(MISSING),
    };
    if d.get_bool("isActive") == Ok(false) {
        return Err(DENIED);
    }
    let user = view(d);
    let claims = Claims {
        id: required(&user, "_id")?.into(),
        email: required(&user, "email")?.into(),
        role: string(&user, "role").into(),
        exp: Utc::now().timestamp() + 604800,
    };
    let token = encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(app.secret.as_bytes()),
    )
    .map_err(|_| INTERNAL)?;
    Ok((
        status,
        Json(json!({"success":true,"user":user,"token":token})),
    ))
}
pub async fn me(
    State(app): State<App>,
    Path(action): Path<String>,
    h: HeaderMap,
) -> Result<Json<Value>> {
    if action != "me" {
        return Err(MISSING);
    }
    Ok(Json(
        json!({"success":true,"user":current(&app,&h).await?.profile}),
    ))
}
pub async fn update(
    State(app): State<App>,
    Path(action): Path<String>,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Json<Value>> {
    let u = current(&app, &h).await?;
    let mut changes = doc! {"updatedAt":DateTime::now()};
    match action.as_str() {
        "me" => {
            for k in ["name", "phone", "avatar"] {
                if let Some(s) = v[k].as_str() {
                    changes.insert(k, s);
                }
            }
        }
        "change-password" => {
            verify(required(&v, "currentPassword")?, &u.password).await?;
            changes.insert("password", hash(required(&v, "newPassword")?).await?);
        }
        _ => return Err(MISSING),
    }
    let d = app
        .table("users")
        .find_one_and_update(doc! {"_id":u.uid}, doc! {"$set":changes})
        .return_document(ReturnDocument::After)
        .await?
        .ok_or(MISSING)?;
    Ok(Json(
        json!({"success":true,"user":view(d),"message":"Profile updated successfully"}),
    ))
}
