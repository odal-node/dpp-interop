//! Reads one JSON-LD document from standard input and writes it as N-Triples.
//!
//! The document must bring its whole context: nothing is fetched, and a context named by
//! its address is an error. Blank nodes are numbered in the order they appear, so the same
//! document gives the same bytes each time, and a sha256 of them means something.

use std::collections::HashMap;
use std::io::{Read, Write, stdin, stdout};
use std::process::ExitCode;

use oxjsonld::JsonLdParser;
use oxrdf::{BlankNode, GraphName, NamedOrBlankNode, Term, Triple};

/// Gives each blank node its number, by the name the parser gave it.
#[derive(Default)]
struct Numbers(HashMap<BlankNode, BlankNode>);

impl Numbers {
    fn of(&mut self, node: BlankNode) -> BlankNode {
        let next = self.0.len();
        self.0
            .entry(node)
            .or_insert_with(|| BlankNode::new_unchecked(format!("b{next}")))
            .clone()
    }
}

fn to_triples(document: &[u8]) -> Result<String, String> {
    let mut numbers = Numbers::default();
    let mut lines = String::new();
    for quad in JsonLdParser::new().for_slice(document) {
        let quad = quad.map_err(|error| error.to_string())?;
        if quad.graph_name != GraphName::DefaultGraph {
            return Err(format!(
                "{} is a named graph, which N-Triples cannot say",
                quad.graph_name
            ));
        }
        let subject = match quad.subject {
            NamedOrBlankNode::BlankNode(node) => numbers.of(node).into(),
            named => named,
        };
        let object = match quad.object {
            Term::BlankNode(node) => numbers.of(node).into(),
            other => other,
        };
        lines.push_str(&format!(
            "{} .\n",
            Triple::new(subject, quad.predicate, object)
        ));
    }
    if lines.is_empty() {
        return Err(
            "the document says nothing: no member of it is a term of its context".to_owned(),
        );
    }
    Ok(lines)
}

fn main() -> ExitCode {
    let mut document = Vec::new();
    let written = stdin()
        .read_to_end(&mut document)
        .map_err(|error| error.to_string())
        .and_then(|_| to_triples(&document))
        .and_then(|lines| {
            stdout()
                .write_all(lines.as_bytes())
                .map_err(|error| error.to_string())
        });
    match written {
        Ok(()) => ExitCode::SUCCESS,
        Err(reason) => {
            eprintln!("triples: {reason}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::to_triples;

    #[test]
    fn blank_nodes_are_numbered_in_order_and_the_bytes_repeat() {
        let document =
            br#"{"@context": {"@vocab": "https://example.com/"}, "a": {"b": 1}, "c": {"d": "x"}}"#;
        let lines = to_triples(document).expect("triples");
        assert!(
            lines.contains("_:b0 <https://example.com/a> _:b1 ."),
            "{lines}"
        );
        assert_eq!(lines, to_triples(document).expect("triples"));
    }

    #[test]
    fn a_number_with_a_type_keeps_it() {
        let document = br#"{"@context": {"w": {"@id": "https://example.com/w", "@type": "http://www.w3.org/2001/XMLSchema#double"}}, "w": 12.5}"#;
        let lines = to_triples(document).expect("triples");
        assert!(
            lines.contains("^^<http://www.w3.org/2001/XMLSchema#double>"),
            "{lines}"
        );
    }

    #[test]
    fn a_context_by_address_a_named_graph_and_a_document_of_no_terms_are_refused() {
        assert!(to_triples(br#"{"@context": "https://example.com/context", "a": 1}"#).is_err());
        assert!(to_triples(br#"{"@id": "https://example.com/g", "@graph": [{"@id": "https://example.com/s", "https://example.com/p": 1}]}"#).is_err());
        assert!(to_triples(br#"{"a": 1}"#).is_err());
        assert!(to_triples(b"not JSON").is_err());
    }
}
