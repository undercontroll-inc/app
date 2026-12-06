export function buildCustomerPayload(form) {
  return {
    name: form.name.trim(),
    lastName: form.lastName.trim(),
    phone: form.phone.trim(),
    email: form.email.trim(),
    cpf: form.cpf.trim(),
    CEP: form.CEP.trim(),
    address: [form.address.trim(), form.number.trim()].filter(Boolean).join(", "),
    hasWhatsApp: form.hasWhatsApp,
    userType: "CUSTOMER",
  };
}
