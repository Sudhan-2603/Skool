use super::*;
#[test]
fn aliases_and_input() {
    assert_eq!(records::collection("libraryBooks").unwrap(), "librarybooks");
    assert!(records::collection("system.users").is_err());
    assert!(document(&json!({"field":{"$gt":null}})).is_err());
    assert_eq!(
        view(doc! {"user":{"password":"secret","name":"Sam"}}),
        json!({"user":{"name":"Sam"}})
    );
    let d = records::prepare(
        "examresults",
        json!({"marksObtained":82,"maxMarks":100}),
        Bson::Null,
        true,
    )
    .unwrap();
    assert_eq!(d.get_str("grade").unwrap(), "A");
}
#[tokio::test]
async fn mongo_api() {
    use axum::body::{to_bytes, Body};
    use tower::ServiceExt;
    let Ok(uri) = env::var("TEST_MONGODB_URI") else {
        return;
    };
    let db = Client::with_uri_str(uri)
        .await
        .unwrap()
        .database(&format!("skool_test_{}", ObjectId::new()));
    let service = router(App {
        db: db.clone(),
        secret: "test".repeat(10),
    });
    let call = |method: &str, path: &str, v: Value, token: &str, status: u16| {
        let req = axum::http::Request::builder()
            .method(method)
            .uri(format!("/api/{path}"))
            .header("content-type", "application/json")
            .header("authorization", format!("Bearer {token}"))
            .body(Body::from(v.to_string()))
            .unwrap();
        let svc = service.clone();
        let label = format!("{method} {path}");
        async move {
            let res = svc.oneshot(req).await.unwrap();
            assert_eq!(res.status().as_u16(), status, "{label}");
            serde_json::from_slice::<Value>(&to_bytes(res.into_body(), 1024 * 1024).await.unwrap())
                .unwrap()
        }
    };
    call("GET", "health", Value::Null, "", 200).await;
    call("GET", "students", Value::Null, "", 401).await;
    let creds = json!({"email":"test@example.com","password":"test-pass"});
    let session = call("POST", "auth/register", creds.clone(), "", 201).await;
    let t = string(&session, "token");
    call("POST", "classes", json!({"name":"Math"}), t, 403).await;
    db.collection::<Document>("users")
        .update_one(doc! {}, doc! {"$set":{"role":"admin"}})
        .await
        .unwrap();
    let login = call("POST", "auth/login", creds, "", 200).await;
    assert!(login["user"].get("password").is_none());
    let token = string(&login, "token");
    let result = call("POST", "classes", json!({"name":"Math"}), token, 201).await;
    let path = format!("classes/{}", string(&result, "_id"));
    call("PUT", &path, json!({"name":"Physics"}), token, 200).await;
    let rows = call("GET", "classes", Value::Null, token, 200).await;
    assert_eq!(rows["items"][0]["name"], "Physics");
    call("GET", "stats/overview", Value::Null, token, 200).await;
    call("DELETE", &path, Value::Null, token, 200).await;
    call("GET", &path, Value::Null, token, 404).await;
    let student = call("POST", "students", json!({"name":"Robin"}), token, 201).await;
    let sid = string(&student, "_id");
    let mark = json!({"classId":"room","date":"2026-01-31","records":[{"studentId":sid,"status":"present"}]});
    for _ in 0..2 {
        call("POST", "attendance/mark", mark.clone(), token, 200).await;
    }
    let summary = format!("attendance/summary?studentId={sid}&month=1&year=2026");
    let attendance = call("GET", &summary, Value::Null, token, 200).await;
    assert_eq!(attendance["summary"]["present"], 1);

    let fee = call("POST", "finance/fees", json!({"amount":500,"discount":50,"student":sid}), token, 201).await;
    let payment = format!("finance/fees/{}/pay", string(&fee, "_id"));
    call("PUT", &payment, json!({}), token, 200).await;
    let totals = call("GET", "finance/summary", Value::Null, token, 200).await;
    assert_eq!(totals["summary"]["collected"], 450.0);

    let book = call("POST", "libraryBooks", json!({"title":"Test"}), token, 201).await;
    let key = string(&book, "_id");
    let loan = json!({"studentId":sid,"dueDate":"2026-02-01"});
    for (action, status) in [("borrow", 200), ("borrow", 400), ("return", 200), ("return", 400)] {
        let path = format!("library/{key}/{action}");
        call("POST", &path, loan.clone(), token, status).await;
    }
    let results = json!({"records":[{"student":sid,"examType":"final","marksObtained":45,"maxMarks":50}]});
    call("POST", "results/bulk", results, token, 201).await;
    let report = format!("results/report/{sid}/final");
    let card = call("GET", &report, Value::Null, token, 200).await;
    assert_eq!(card["summary"]["percentage"], "90.0");
    db.drop().await.unwrap();
}
