use std::io::Write;
use std::process::{Command, Output, Stdio};

fn run(mode: &str, data: &str) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_baticraft"))
        .arg(mode)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(data.as_bytes())
        .unwrap();
    child.wait_with_output().unwrap()
}

#[test]
fn demo() {
    let out = run("demo", "");
    assert!(out.status.success());
    assert_eq!(out.stdout, b"HT=19000 TVA=2900 TTC=21900\n");
}

#[test]
fn mixed_vat_and_discount() {
    let out = run("quote", "1000;123;0;2000\r\n2500;400;1000;550\r\n");
    assert!(out.status.success());
    assert_eq!(out.stdout, b"HT=1023 TVA=75 TTC=1098\n");
    assert!(out.stderr.is_empty());
}

#[test]
fn fail_without_returning_partial_totals() {
    for invalid in [
        "1;0;0",
        "1;0;0;0;0",
        "1;0;0;-1",
        "1,5;12;0;0",
        "1000;1;0;10001",
        "",
    ] {
        let out = run("quote", &format!("1000;123;0;2000\n{invalid}\n"));
        assert_eq!(out.status.code(), Some(2));
        assert!(out.stdout.is_empty());
        assert!(out.stderr.starts_with(b"ligne 2"));
    }
}
