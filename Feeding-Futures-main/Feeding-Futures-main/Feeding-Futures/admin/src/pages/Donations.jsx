import React, { useState } from "react";
import TableComponent from "../components/TableComponent";
import { useAdminPage } from "../useAdminPage.js";

const Donations = ({ isDarkMode }) => {
  const [page, setPage] = useState(1);
  const result = useAdminPage("donations", page);
  // Columns for the donations table
  const columns = [
    { header: "Photo", field: "imageUrl" },
    { header: "Name", field: "name" },
    { header: "Food", field: "foodname" },
    { header: "Type", field: "meal" },
    { header: "Category", field: "category" },
    { header: "Phone No", field: "phoneno" },
    { header: "Address", field: "address" },
    { header: "District", field: "district" },
    { header: "Quantity", field: "quantity" },
    { header: "Status", field: "status" },
    { header: "Date", field: "createdAt" },
  ];

  // Handle missing or empty data safely & sort by latest date

  return (
    <div className="admin-page m-1 md:m-5">
      <h2 className="admin-fade-up text-3xl font-bold mb-6 text-sky-700 dark:text-sky-400">
        User Donations
      </h2>
      <TableComponent
        title="Donations"
        columns={columns}
        data={result.data}
        loading={result.loading}
        isDarkMode={isDarkMode}
        page={page} total={result.total} onPageChange={setPage} error={result.error}
      />
    </div>
  );
};

export default Donations;
